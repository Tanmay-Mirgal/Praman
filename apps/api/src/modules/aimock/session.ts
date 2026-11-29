import { Types } from "mongoose";
import { canTransition, isTerminalState, type SessionState } from "@praman/shared";
import { AiMockSession } from "../../db/models";
import { runWithTenant } from "../../db/context";
import { config } from "../../config";
import { AppError, notFound, parseObjectId } from "../../util/errors";

export type SessionDoc = InstanceType<typeof AiMockSession>;

/** Loads a session only if it belongs to this student. Everything else is a 404, never a 403, so ids cannot be probed. */
export async function ownSession(userId: string, id: string): Promise<SessionDoc> {
  const s = await AiMockSession.findOne({ _id: parseObjectId(id, "Interview"), userId: new Types.ObjectId(userId) });
  if (!s) throw notFound("Interview");
  return s;
}

/**
 * The only way state changes. A compare-and-set on the current state makes every transition atomic, so a replayed or
 * parallel request cannot move a session twice, skip a round or leave a terminal state.
 */
export async function transition(
  s: SessionDoc | { _id: unknown },
  from: SessionState | SessionState[],
  to: SessionState,
  set: Record<string, unknown> = {},
): Promise<SessionDoc> {
  const froms = Array.isArray(from) ? from : [from];
  for (const f of froms) if (!canTransition(f, to)) throw new AppError(409, "invalid_transition", `Cannot move from ${f} to ${to}`);
  const next = await AiMockSession.findOneAndUpdate(
    { _id: s._id, state: { $in: froms } },
    { $set: { ...set, state: to, lastActiveAt: new Date(), ...(isTerminalState(to) ? { active: false } : {}) } },
    { new: true },
  );
  if (!next) {
    const cur = await AiMockSession.findById(s._id).select("state").lean();
    throw new AppError(409, "invalid_state", `This step is not available right now (the interview is ${cur?.state ?? "missing"}).`, { state: cur?.state });
  }
  return next;
}

export async function touch(id: unknown): Promise<void> {
  await AiMockSession.updateOne({ _id: id }, { $set: { lastActiveAt: new Date() } });
}

export function newExpiry(): Date {
  return new Date(Date.now() + config.aimock.sessionTtlHours * 3600 * 1000);
}

/** Cost and usage limits per session. Atomic so parallel calls cannot overshoot. */
export async function chargeLlm(sessionId: unknown, n = 1): Promise<void> {
  const r = await AiMockSession.findOneAndUpdate(
    { _id: sessionId, "usage.llmCalls": { $lte: config.aimock.maxLlmCallsPerSession - n } },
    { $inc: { "usage.llmCalls": n } },
  );
  if (!r) throw new AppError(429, "usage_limit", "This mock interview has used its AI usage allowance. Start a new attempt to continue.");
}
export async function chargeExec(sessionId: unknown, n = 1): Promise<void> {
  const r = await AiMockSession.findOneAndUpdate(
    { _id: sessionId, "usage.execRuns": { $lte: config.aimock.maxExecRunsPerSession - n } },
    { $inc: { "usage.execRuns": n } },
  );
  if (!r) throw new AppError(429, "usage_limit", "You have reached the code-run limit for this attempt.");
}

// ---------------------------------------------------------------- background jobs (in-process)

const running = new Set<string>();
export const jobRunning = (key: string): boolean => running.has(key);

/**
 * Long AI work (generation, evaluation) runs outside the request. It is idempotent per key, runs inside the tenant,
 * and reports failure through the session state, never by throwing. On a single API instance this is an in-process
 * queue; the sweeper in lifecycle.ts re-starts stuck work after a restart. A multi-instance deployment would move this
 * to a durable queue (documented in docs/AI_MOCK_INTERVIEW.md).
 */
export function runJob(key: string, tenantId: string, fn: () => Promise<void>, onError: (e: unknown) => Promise<void>): boolean {
  if (running.has(key)) return false;
  running.add(key);
  setImmediate(() => {
    runWithTenant(tenantId, async () => {
      try {
        await fn();
      } catch (e) {
        console.error(`[aimock-job] ${key} failed:`, e instanceof Error ? e.message : e);
        try {
          await onError(e);
        } catch (e2) {
          console.error(`[aimock-job] ${key} error handler failed:`, e2 instanceof Error ? e2.message : e2);
        }
      } finally {
        running.delete(key);
      }
    });
  });
  return true;
}

/** Waits for a background job in tests and in retry paths. */
export async function waitForJobs(timeoutMs = 20_000): Promise<void> {
  const start = Date.now();
  while (running.size && Date.now() - start < timeoutMs) await new Promise((r) => setTimeout(r, 25));
}

export const errMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e)).slice(0, 400);
