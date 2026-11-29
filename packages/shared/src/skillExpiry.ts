import type { Evidence } from "./skillTiers";

/** A proof (test, sign-off or linked repo) counts for a year. Evidence with no date (older data) never expires. */
export const PROOF_VALID_DAYS = 365;
export const EXPIRING_SOON_DAYS = 30;
const DAY = 86_400_000;

export type ProofState = "current" | "expiring" | "expired" | "untimed";

/** When one piece of evidence stops counting; null when it carries no date. */
export const evidenceExpiry = (e: Pick<Evidence, "verifiedAt">): Date | null =>
  e.verifiedAt ? new Date(new Date(e.verifiedAt).getTime() + PROOF_VALID_DAYS * DAY) : null;

/** Valid through the whole of day 365; expired only after that. */
export const isExpired = (e: Pick<Evidence, "verifiedAt">, now: Date): boolean => {
  const x = evidenceExpiry(e);
  return x !== null && now.getTime() > x.getTime();
};

const latest = (dates: Date[]): Date | null => (dates.length ? new Date(Math.max(...dates.map((d) => d.getTime()))) : null);

/** Where a skill's proof stands. Skills with no proof, or any undated live proof, are "untimed". */
export function proofState(evidence: Evidence[], now: Date): { state: ProofState; expiresAt: string | null; lastVerifiedAt: string | null } {
  const lastVerifiedAt = latest(evidence.filter((e) => e.verifiedAt).map((e) => new Date(e.verifiedAt!)))?.toISOString() ?? null;
  const live = evidence.filter((e) => !e.expired);
  if (live.length === 0) {
    const gone = latest(evidence.map((e) => evidenceExpiry(e)).filter((d): d is Date => d !== null));
    return evidence.length ? { state: "expired", expiresAt: gone?.toISOString() ?? null, lastVerifiedAt } : { state: "untimed", expiresAt: null, lastVerifiedAt };
  }
  if (live.some((e) => !e.verifiedAt)) return { state: "untimed", expiresAt: null, lastVerifiedAt };
  const until = latest(live.map((e) => evidenceExpiry(e)!))!;
  const soon = until.getTime() - now.getTime() <= EXPIRING_SOON_DAYS * DAY;
  return { state: soon ? "expiring" : "current", expiresAt: until.toISOString(), lastVerifiedAt };
}
