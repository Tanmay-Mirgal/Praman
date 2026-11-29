import { describe, expect, it } from "vitest";
import { skillEvidence, skillTier, type TierInput } from "./skillTiers";
import { EXPIRING_SOON_DAYS, PROOF_VALID_DAYS, proofState } from "./skillExpiry";
import { TIER_WEIGHT } from "./skillTiers";

const DAY = 86_400_000;
const T0 = new Date("2026-01-01T00:00:00Z");
const at = (days: number) => new Date(T0.getTime() + days * DAY);
const empty: TierInput = { confirmations: [], skillTests: [], assessments: [], mock: [], githubProjects: [] };
const withTest = (when: Date, skill = "SQL"): TierInput => ({ ...empty, skillTests: [{ id: "t1", skill, percent: 90, at: when.toISOString() }] });

describe("proof expiry", () => {
  it("uses a one-year validity and a 30-day warning", () => {
    expect([PROOF_VALID_DAYS, EXPIRING_SOON_DAYS]).toEqual([365, 30]);
  });

  it("a verified skill 364 days old is current", () => {
    const ev = skillEvidence("SQL", withTest(T0), at(200));
    expect(proofState(ev, at(200)).state).toBe("current");
    expect(skillTier(skillEvidence("SQL", withTest(T0), at(364)))).toBe("verified");
  });

  it("365 days old is still valid and 366 is expired", () => {
    expect(skillTier(skillEvidence("SQL", withTest(T0), at(365)))).toBe("verified");
    const ev = skillEvidence("SQL", withTest(T0), at(366));
    expect(skillTier(ev)).toBe("claimed");
    expect(proofState(ev, at(366))).toMatchObject({ state: "expired", expiresAt: at(365).toISOString(), lastVerifiedAt: T0.toISOString() });
  });

  it("within 30 days of expiry it is expiring, with the expiry date", () => {
    const ev = skillEvidence("SQL", withTest(T0), at(340));
    expect(proofState(ev, at(340))).toMatchObject({ state: "expiring", expiresAt: at(365).toISOString() });
    expect(proofState(skillEvidence("SQL", withTest(T0), at(334)), at(334)).state).toBe("current");
  });

  it("evidence without a date is untimed and never expires", () => {
    const input: TierInput = { ...empty, confirmations: [{ skill: "SQL", at: null }] };
    const ev = skillEvidence("SQL", input, at(5000));
    expect(skillTier(ev)).toBe("verified");
    expect(proofState(ev, at(5000))).toMatchObject({ state: "untimed", expiresAt: null });
  });

  it("a skill with no evidence is untimed, not expired", () => {
    expect(proofState([], at(1)).state).toBe("untimed");
  });

  it("a newer passing test refreshes an expired skill", () => {
    const input: TierInput = { ...empty, skillTests: [{ id: "old", skill: "SQL", percent: 85, at: T0.toISOString() }, { id: "new", skill: "SQL", percent: 82, at: at(400).toISOString() }] };
    const ev = skillEvidence("SQL", input, at(410));
    expect(skillTier(ev)).toBe("verified");
    expect(proofState(ev, at(410)).state).toBe("current");
  });

  it("an expired project proof drops too, and an expired skill weighs like a claimed one", () => {
    const gh: TierInput = { ...empty, githubProjects: [{ id: "p", title: "x", repoFullName: "a/b", skills: ["Go"], detectedSkills: ["Go"], importedAt: T0.toISOString() }] };
    expect(skillTier(skillEvidence("Go", gh, at(100)))).toBe("project_backed");
    const tier = skillTier(skillEvidence("Go", gh, at(400)));
    expect(tier).toBe("claimed");
    expect(TIER_WEIGHT[tier]).toBe(0.25);
  });
});
