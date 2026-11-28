import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { ApprovalItem, Attestation, Evidence, Skill, StudentSkill, Tenant, User, VivaSession } from "../db/models";
import { runWithTenant } from "../db/context";
import { config } from "../config";
import { canTransition, canVerify, expireSkills, verifySkill } from "../modules/skills/stateMachine";
import { startViva, submitAnswers } from "../modules/viva/service";
import { grantConsent } from "../modules/consent/service";
import { importRepos } from "../modules/github/service";
import { seedDatabase } from "../seed/seed";
import { mockOctokit } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

let tenantId: string;
let userId: string;
let reviewer: Types.ObjectId;

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ studentsPerTenant: 1, reset: true });
  tenantId = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
  await runWithTenant(tenantId, async () => {
    const u = await User.create({ role: "student", name: "SM Student", githubLogin: "octo", githubId: 777 });
    userId = String(u._id);
    reviewer = (await User.findOne({ role: "officer" }))!._id;
    await grantConsent(userId);
    await importRepos(mockOctokit("octo"), userId);
  });
});
afterAll(stopTestDb);

const inTenant = <T>(fn: () => Promise<T>) => runWithTenant(tenantId, fn);
const skillNamed = async (label: string) => StudentSkill.findOne({ userId, skillId: (await Skill.findOne({ label }))!._id });

describe("state machine (pure)", () => {
  it("has no edge that lowers a skill because of a viva", () => {
    expect(canTransition("claimed", "verified")).toBe(false); // cannot skip evidence
    expect(canTransition("claimed", "evidence_linked")).toBe(true);
    expect(canTransition("evidence_linked", "verified")).toBe(true);
    expect(canTransition("verified", "expired")).toBe(true);
    expect(canTransition("expired", "verified")).toBe(false);
    // only the attestation route may verify without prior repo evidence
    expect(canTransition("claimed", "verified", { attested: true })).toBe(true);
    expect(canTransition("verified", "verified", { attested: true })).toBe(true);
  });

  it("canVerify needs (evidence OR attestation) AND an approved check", () => {
    expect(canVerify({ evidenceCount: 1, attestationCount: 0, approvedCheck: true }).ok).toBe(true);
    expect(canVerify({ evidenceCount: 0, attestationCount: 1, approvedCheck: true }).ok).toBe(true);
    expect(canVerify({ evidenceCount: 0, attestationCount: 0, approvedCheck: true }).ok).toBe(false);
    expect(canVerify({ evidenceCount: 3, attestationCount: 1, approvedCheck: false }).ok).toBe(false);
  });
});

describe("hard rule 1: verified needs evidence/attestation AND an approved check", () => {
  it("refuses without an approved approval item", async () => {
    await inTenant(async () => {
      const ss = (await skillNamed("TypeScript"))!;
      const pending = await ApprovalItem.create({ kind: "viva_grade", refId: ss._id, payload: { studentSkillId: String(ss._id) } });
      await expect(verifySkill(ss._id, pending._id, "viva", String(reviewer))).rejects.toMatchObject({ code: "verification_refused" });
      expect((await skillNamed("TypeScript"))!.state).toBe("evidence_linked");
    });
  });

  it("refuses a claimed skill with no evidence even if an approval exists", async () => {
    await inTenant(async () => {
      const go = await Skill.findOne({ label: "Go" });
      const ss = await StudentSkill.create({ userId, skillId: go!._id, state: "claimed" });
      const item = await ApprovalItem.create({
        kind: "viva_grade",
        refId: ss._id,
        status: "approved",
        payload: { studentSkillId: String(ss._id) },
      });
      await expect(verifySkill(ss._id, item._id, "viva", String(reviewer))).rejects.toMatchObject({ code: "invalid_transition" });
    });
  });

  it("refuses an approved check that references a different skill", async () => {
    await inTenant(async () => {
      const ss = (await skillNamed("TypeScript"))!;
      const other = await ApprovalItem.create({ kind: "viva_grade", refId: ss._id, status: "approved", payload: { studentSkillId: String(new Types.ObjectId()) } });
      await expect(verifySkill(ss._id, other._id, "viva", String(reviewer))).rejects.toMatchObject({ code: "verification_refused" });
    });
  });

  it("verifies with evidence + approval, setting a 12-month expiry", async () => {
    await inTenant(async () => {
      const ss = (await skillNamed("Express"))!;
      expect(await Evidence.countDocuments({ studentSkillId: ss._id })).toBeGreaterThan(0);
      const item = await ApprovalItem.create({ kind: "viva_grade", refId: ss._id, status: "approved", payload: { studentSkillId: String(ss._id) } });
      const v = await verifySkill(ss._id, item._id, "viva", String(reviewer));
      expect(v.state).toBe("verified");
      const months = (v.expiresAt!.getFullYear() - v.verifiedAt!.getFullYear()) * 12 + v.expiresAt!.getMonth() - v.verifiedAt!.getMonth();
      expect(months).toBe(12);
    });
  });

  it("verifies via mentor attestation without repo evidence", async () => {
    await inTenant(async () => {
      const sk = await Skill.findOne({ label: "Kotlin" });
      const ss = await StudentSkill.create({ userId, skillId: sk!._id, state: "evidence_linked", source: "manual" });
      await Attestation.create({ studentSkillId: ss._id, mentorId: reviewer, note: "Saw the app" });
      const item = await ApprovalItem.create({ kind: "attestation", refId: ss._id, status: "approved", payload: { studentSkillId: String(ss._id) } });
      const v = await verifySkill(ss._id, item._id, "attestation", String(reviewer));
      expect(v.state).toBe("verified");
      expect(v.source).toBe("attestation");
    });
  });
});

describe("hard rule 2: a failed viva never lowers any state", () => {
  it("keeps evidence_linked, enforces cooldown, then allows retry", async () => {
    await inTenant(async () => {
      const ss = (await skillNamed("MongoDB"))!;
      expect(ss.state).toBe("evidence_linked");
      const octo = mockOctokit("octo");
      const viva = await startViva(octo, userId, ss._id);
      expect(viva.questions).toHaveLength(5);

      // one-word answers -> fixture grader scores 0 -> failed
      const failed = await submitAnswers(userId, viva._id, viva.questions.map((q) => ({ questionId: q.id!, text: "dunno" })));
      expect(failed.status).toBe("failed");
      expect((await StudentSkill.findById(ss._id))!.state).toBe("evidence_linked");
      expect(await ApprovalItem.countDocuments({ refId: viva._id })).toBe(0);

      await expect(startViva(octo, userId, ss._id)).rejects.toMatchObject({ code: "viva_cooldown" });

      const original = config.vivaRetryMinutes;
      config.vivaRetryMinutes = 0;
      try {
        const retry = await startViva(octo, userId, ss._id);
        expect(String(retry._id)).not.toBe(String(viva._id));
      } finally {
        config.vivaRetryMinutes = original;
      }
      expect(await VivaSession.countDocuments({ studentSkillId: ss._id })).toBe(2);
      expect((await StudentSkill.findById(ss._id))!.state).toBe("evidence_linked");
    });
  });
});

describe("expiry", () => {
  it("moves verified skills past expiresAt to expired and leaves others alone", async () => {
    await inTenant(async () => {
      const past = (await skillNamed("Express"))!;
      await StudentSkill.updateOne({ _id: past._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
      const fresh = (await skillNamed("Kotlin"))!;

      const n = await expireSkills();
      expect(n).toBeGreaterThanOrEqual(1);
      expect((await StudentSkill.findById(past._id))!.state).toBe("expired");
      expect((await StudentSkill.findById(fresh._id))!.state).toBe("verified");
      expect(await expireSkills()).toBe(0); // idempotent
    });
  });
});
