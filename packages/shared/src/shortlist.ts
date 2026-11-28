import type { EligibilityResult } from "./eligibility";

export interface Applicant {
  applicationId: string;
  name: string;
  result: EligibilityResult;
  appliedAt: Date | string;
}
export interface ProposedCandidate {
  applicationId: string;
  name: string;
  score: number;
  reasons: string[];
  needsConfirmation: boolean;
}
export interface ShortlistProposal {
  proposed: ProposedCandidate[];
  excluded: Array<{ applicationId: string; name: string; reason: string }>;
}

/** Ranks real applications against the drive's confirmed criteria. Every line is traceable to the profile. */
export function proposeShortlist(applicants: Applicant[], limit = 10): ShortlistProposal {
  const excluded: ShortlistProposal["excluded"] = [];
  const scored: ProposedCandidate[] = [];
  for (const a of applicants) {
    if (a.result.verdict === "not_eligible") {
      excluded.push({ applicationId: a.applicationId, name: a.name, reason: a.result.summary });
      continue;
    }
    const req = a.result.required;
    const pref = a.result.preferred;
    // The shortlist is built strictly from verified skills: every required skill must be Verified, never just claimed.
    const notVerified = req.filter((m) => m.status !== "verified").map((m) => `${m.skill} (${m.matched ? (m.status === "evidence_linked" ? "In Progress" : "Unverified") : "missing"})`);
    if (notVerified.length) {
      excluded.push({ applicationId: a.applicationId, name: a.name, reason: `Required skills not verified: ${notVerified.join(", ")}` });
      continue;
    }
    const reqHave = req.filter((r) => r.matched);
    const prefHave = pref.filter((p) => p.matched);
    const strong = [...req, ...pref].filter((m) => m.matched && (m.status === "verified" || m.status === "evidence_linked"));
    // Proof outranks claims: a verified skill is worth far more than a self-declared one.
    const worth = (m: { matched: boolean; status: string | null }, base: number) => (!m.matched ? 0 : m.status === "verified" ? base * 3 : m.status === "evidence_linked" ? base * 2 : base);
    const score = req.reduce((n, m) => n + worth(m, 10), 0) + pref.reduce((n, m) => n + worth(m, 3), 0);
    const unproven = req.filter((m) => m.matched && m.status === "self_declared").map((m) => m.skill);
    const reasons = [
      req.length ? `Matches ${reqHave.length} of ${req.length} required skills` : "No required skills set",
      unproven.length ? `Required but only self-declared (no proof yet): ${unproven.join(", ")}` : "",
      pref.length ? `Matches ${prefHave.length} of ${pref.length} preferred skills (preferred skills only rank, they never exclude)` : "",
      strong.length
        ? `${strong.length} matched skill(s) backed by evidence or verification: ${strong.map((s) => s.skill).join(", ")}`
        : "Matched skills are self-declared only",
      a.result.verdict === "needs_confirmation" ? "Academic records still need officer confirmation" : "",
    ].filter(Boolean);
    scored.push({
      applicationId: a.applicationId,
      name: a.name,
      score,
      reasons,
      needsConfirmation: a.result.verdict === "needs_confirmation",
    });
  }
  const byDate = new Map(applicants.map((a) => [a.applicationId, new Date(a.appliedAt).getTime()]));
  scored.sort((x, y) => y.score - x.score || (byDate.get(x.applicationId) ?? 0) - (byDate.get(y.applicationId) ?? 0));
  return { proposed: scored.slice(0, limit), excluded };
}
