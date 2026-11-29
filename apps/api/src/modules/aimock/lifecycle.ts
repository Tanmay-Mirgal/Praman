import { isTerminalState } from "@praman/shared";
import { AiMockSession } from "../../db/models";
import { runWithTenant } from "../../db/context";
import { tenantIdOf, unscoped } from "../../db/tenantPlugin";
import { analyseAptitude, runAptitudeGeneration, submitAptitude } from "./aptitude";
import { finishCoding, generateCoding } from "./coding";
import type { InterviewContext } from "./context";
import { ensureEvaluationJob } from "./evaluation";
import { errMessage, jobRunning, runJob, transition, type SessionDoc } from "./session";

/** Starts (or restarts) background generation for a round. Failure moves the session to FAILED so the student can retry. */
export function startAptitudeGeneration(s: SessionDoc): void {
  const id = String(s._id);
  runJob(
    `gen-apt:${id}`,
    tenantIdOf(s),
    async () => {
      const fresh = (await AiMockSession.findById(id))!;
      const resuming = fresh.state === "APTITUDE_IN_PROGRESS" && fresh.rounds?.aptitude?.generation?.status === "generating";
      if (fresh.state !== "GENERATING_APTITUDE" && !resuming) return;
      await runAptitudeGeneration(fresh);
    },
    async (e) => {
      const fresh = await AiMockSession.findById(id);
      if (fresh?.state === "GENERATING_APTITUDE") await transition(fresh, "GENERATING_APTITUDE", "FAILED", { failedFrom: "GENERATING_APTITUDE", error: errMessage(e) });
      // The round is already open: keep what was delivered and say the deck is partial.
      else if (fresh?.state === "APTITUDE_IN_PROGRESS") await AiMockSession.updateOne({ _id: id }, { $set: { "rounds.aptitude.generation.status": "partial" } });
    },
  );
}

export function startCodingGeneration(s: SessionDoc): void {
  const id = String(s._id);
  runJob(
    `gen-code:${id}`,
    tenantIdOf(s),
    async () => {
      const fresh = (await AiMockSession.findById(id))!;
      const resuming = fresh.state === "CODING_IN_PROGRESS" && fresh.rounds?.coding?.generation?.status === "generating";
      if (fresh.state !== "GENERATING_CODING_TEST" && !resuming) return;
      await generateCoding(fresh, fresh.context as InterviewContext);
    },
    async (e) => {
      const fresh = await AiMockSession.findById(id);
      if (fresh?.state === "GENERATING_CODING_TEST") await transition(fresh, "GENERATING_CODING_TEST", "FAILED", { failedFrom: "GENERATING_CODING_TEST", error: errMessage(e) });
      else if (fresh?.state === "CODING_IN_PROGRESS") await AiMockSession.updateOne({ _id: id }, { $set: { "rounds.coding.generation.status": "partial" } });
    },
  );
}

export function startAptitudeAnalysis(s: SessionDoc): void {
  runJob(`apt:${s._id}`, tenantIdOf(s), async () => analyseAptitude((await AiMockSession.findById(s._id))!), async () => undefined);
}

const GRACE_MS = 3000;
const DISCONNECT_GRACE_MS = 3 * 60_000;
/** Generation that a restart cut short is carried on if it was started recently; an older one is failed so Retry shows it. */
const RESTART_RESUME_MS = 15 * 60_000;
const recent = (s: SessionDoc) => Date.now() - new Date((s as { updatedAt?: Date }).updatedAt ?? 0).getTime() < RESTART_RESUME_MS;

/**
 * Applies time-based rules the moment a session is touched (and from the sweeper): expiry, the aptitude and coding
 * timers, work stranded by a restart, and an interview whose connection never came back.
 */
export async function settleSession(s: SessionDoc): Promise<SessionDoc> {
  const now = Date.now();
  const id = String(s._id);
  try {
    if (!isTerminalState(s.state) && s.expiresAt && new Date(s.expiresAt).getTime() < now) {
      return await transition(s, s.state, "EXPIRED", {});
    }
    if (s.state === "APTITUDE_IN_PROGRESS" && s.rounds?.aptitude?.deadlineAt && new Date(s.rounds.aptitude.deadlineAt).getTime() + GRACE_MS < now) {
      const { first } = await submitAptitude(s, "timer");
      const fresh = (await AiMockSession.findById(id))!;
      if (first) startAptitudeAnalysis(fresh);
      return fresh;
    }
    if (s.state === "CODING_IN_PROGRESS" && s.rounds?.coding?.deadlineAt && new Date(s.rounds.coding.deadlineAt).getTime() + GRACE_MS < now) {
      return await finishCoding(s);
    }
    if (s.state === "APTITUDE_IN_PROGRESS" && s.rounds?.aptitude?.generation?.status === "generating" && !jobRunning(`gen-apt:${id}`)) {
      startAptitudeGeneration(s); // a restart stranded the background batches: carry on from the last finished one
      return s;
    }
    if (s.state === "GENERATING_APTITUDE" && !jobRunning(`gen-apt:${id}`)) {
      if (recent(s)) {
        startAptitudeGeneration(s); // an API restart (a deploy, or a dev reload) killed the job: start it again, the student should not have to
        return s;
      }
      return await transition(s, "GENERATING_APTITUDE", "FAILED", { failedFrom: "GENERATING_APTITUDE", error: "Generation was interrupted. Please retry." });
    }
    if (s.state === "CODING_IN_PROGRESS" && s.rounds?.coding?.generation?.status === "generating" && !jobRunning(`gen-code:${id}`)) {
      startCodingGeneration(s); // a restart stranded the remaining challenges: carry on from the ones already stored
      return s;
    }
    if (s.state === "GENERATING_CODING_TEST" && !jobRunning(`gen-code:${id}`)) {
      if (recent(s)) {
        startCodingGeneration(s);
        return s;
      }
      return await transition(s, "GENERATING_CODING_TEST", "FAILED", { failedFrom: "GENERATING_CODING_TEST", error: "Generation was interrupted. Please retry." });
    }
    if (s.state === "EVALUATING") ensureEvaluationJob(id, tenantIdOf(s));
    if (s.state === "INTERVIEW_IN_PROGRESS" && s.rounds?.interview?.disconnectedAt && new Date(s.rounds.interview.disconnectedAt).getTime() + DISCONNECT_GRACE_MS < now) {
      return await transition(s, "INTERVIEW_IN_PROGRESS", "INTERRUPTED", { resumeState: "INTERVIEW_IN_PROGRESS" });
    }
  } catch (e) {
    // A concurrent request already moved the session: that is fine, return the current truth.
    const fresh = await AiMockSession.findById(id);
    if (fresh) return fresh;
    throw e;
  }
  return s;
}

let timer: NodeJS.Timeout | undefined;
/** Every minute: apply the same time rules to all active sessions, across colleges. */
export function startSweeper(intervalMs = 60_000): void {
  if (timer) return;
  timer = setInterval(() => {
    void (async () => {
      const rows = await unscoped(AiMockSession.find({ active: true }).select("_id tenantId").lean());
      for (const r of rows) {
        await runWithTenant(String((r as unknown as { tenantId: unknown }).tenantId), async () => {
          const s = await AiMockSession.findById(r._id);
          if (s) await settleSession(s);
        }).catch((e) => console.error("[aimock-sweeper]", errMessage(e)));
      }
    })().catch((e) => console.error("[aimock-sweeper]", errMessage(e)));
  }, intervalMs);
  timer.unref();
}
export function stopSweeper(): void {
  if (timer) clearInterval(timer);
  timer = undefined;
}
