import { canonicalJson, sha256 } from "@praman/shared";
import { Types } from "mongoose";
import { AuditCounter, AuditLog } from "../../db/models";
import { getTenantId } from "../../db/context";

export const GENESIS_HASH = "0".repeat(64);

export function computeHash(
  prevHash: string,
  entry: { seq: number; tenantId: string; actor: string; action: string; payload: unknown },
): string {
  return sha256(
    prevHash +
      canonicalJson({
        seq: entry.seq,
        tenantId: entry.tenantId,
        actor: entry.actor,
        action: entry.action,
        payload: entry.payload,
      }),
  );
}

// Appends are serialized per tenant in-process so the chain never forks (single API instance).
const queues = new Map<string, Promise<unknown>>();

/** The single entry point for audit writes. Requires a tenant context. */
export function append(actor: string, action: string, payload: Record<string, unknown> = {}) {
  const tenantId = getTenantId();
  if (!tenantId) return Promise.reject(new Error("Tenant context required for audit.append"));
  const run = async () => {
    const counter = await AuditCounter.findOneAndUpdate(
      {},
      { $inc: { seq: 1 } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    const seq = counter.seq;
    const prev = seq > 1 ? await AuditLog.findOne({ seq: seq - 1 }) : null;
    const prevHash = prev ? prev.hash : GENESIS_HASH;
    const hash = computeHash(prevHash, { seq, tenantId, actor, action, payload });
    return AuditLog.create({ seq, actor, action, payload, prevHash, hash });
  };
  const prior = queues.get(tenantId) ?? Promise.resolve();
  const next = prior.then(run, run);
  queues.set(
    tenantId,
    next.catch(() => undefined),
  );
  return next;
}

export async function verifyChain(): Promise<{ valid: boolean; brokenAtSeq?: number }> {
  const tenantId = getTenantId();
  if (!tenantId) throw new Error("Tenant context required");
  const entries = await AuditLog.find().sort({ seq: 1 }).lean();
  let prevHash = GENESIS_HASH;
  let expectedSeq = 1;
  for (const e of entries) {
    const ok =
      e.seq === expectedSeq &&
      e.prevHash === prevHash &&
      e.hash === computeHash(prevHash, { ...e, tenantId, payload: e.payload });
    if (!ok) return { valid: false, brokenAtSeq: e.seq };
    prevHash = e.hash;
    expectedSeq++;
  }
  return { valid: true };
}

/** Demo only: edits an old entry payload straight in Mongo (bypassing hooks). */
export async function tamperOldEntry(): Promise<{ seq: number } | null> {
  const tenantId = getTenantId();
  if (!tenantId) throw new Error("Tenant context required");
  const second = await AuditLog.findOne().sort({ seq: 1 }).skip(1).lean();
  const entry = second ?? (await AuditLog.findOne().sort({ seq: 1 }).lean());
  if (!entry) return null;
  await AuditLog.collection.updateOne(
    { _id: entry._id, tenantId: new Types.ObjectId(tenantId) },
    { $set: { payload: { ...(entry.payload as object), tampered: true } } },
  );
  return { seq: entry.seq };
}
