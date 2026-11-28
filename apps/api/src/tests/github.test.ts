import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { Evidence, Skill, StudentSkill, Tenant, User, VivaSession } from "../db/models";
import { runWithTenant } from "../db/context";
import { importRepos } from "../modules/github/service";
import { grantConsent, revokeConsent } from "../modules/consent/service";
import { seedDatabase } from "../seed/seed";
import { mockOctokit } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

let tenantId: string;
let userId: string;

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ studentsPerTenant: 2, reset: true });
  tenantId = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
  await runWithTenant(tenantId, async () => {
    const u = await User.create({ role: "student", name: "Octo Student", githubLogin: "octo", githubId: 4242 });
    userId = String(u._id);
  });
});
afterAll(stopTestDb);

const inTenant = <T>(fn: () => Promise<T>) => runWithTenant(tenantId, fn);

describe("github import", () => {
  it("refuses to import without consent", async () => {
    await inTenant(async () => {
      await expect(importRepos(mockOctokit("octo"), userId)).rejects.toMatchObject({ code: "consent_required" });
    });
  });

  it("rejects a repo with 0 authored commits (fork) and links evidence from the real one", async () => {
    await inTenant(async () => {
      await grantConsent(userId);
      const result = await importRepos(mockOctokit("octo"), userId);

      const forked = result.repos.find((r) => r.repo.endsWith("/forked-lib"))!;
      expect(forked.accepted).toBe(false);
      expect(forked.message).toBe("Rejected: 0 commits authored by you.");
      expect(await Evidence.countDocuments({ repoUrl: /forked-lib/ })).toBe(0);

      // an empty repo (GitHub 409) is skipped with a clear message, not a crash
      const empty = result.repos.find((r) => r.repo.endsWith("/empty-repo"))!;
      expect(empty.accepted).toBe(false);
      expect(empty.message).toMatch(/empty/);

      const mine = result.repos.find((r) => r.repo.endsWith("/my-api"))!;
      expect(mine.accepted).toBe(true);
      expect(mine.skills).toEqual(expect.arrayContaining(["TypeScript", "Express", "MongoDB", "Node.js"]));

      const ts = await Skill.findOne({ label: "TypeScript" });
      const ss = await StudentSkill.findOne({ userId, skillId: ts!._id });
      expect(ss!.state).toBe("evidence_linked");
      const ev = await Evidence.findOne({ studentSkillId: ss!._id });
      expect(ev).toMatchObject({ repoUrl: "https://github.com/octo/my-api", filePath: "src/index.ts" });
      expect(ev!.commitSha).toBe("a".repeat(40));
      // ignored vendor paths never become evidence
      expect(await Evidence.countDocuments({ filePath: /node_modules/ })).toBe(0);
    });
  });

  it("never downgrades a verified skill on re-import", async () => {
    await inTenant(async () => {
      const ts = await Skill.findOne({ label: "TypeScript" });
      await StudentSkill.updateOne({ userId, skillId: ts!._id }, { $set: { state: "verified", verifiedAt: new Date() } });
      await importRepos(mockOctokit("octo"), userId);
      expect((await StudentSkill.findOne({ userId, skillId: ts!._id }))!.state).toBe("verified");
    });
  });
});

describe("consent revoke", () => {
  it("deletes evidence + viva sessions, reverts github skills, records revocation", async () => {
    await inTenant(async () => {
      const uid = new Types.ObjectId(userId);
      const ts = await Skill.findOne({ label: "TypeScript" });
      const ss = await StudentSkill.findOne({ userId: uid, skillId: ts!._id });
      await VivaSession.create({ userId: uid, studentSkillId: ss!._id, status: "failed" });
      // an attested (non-github) skill must survive
      const sql = await Skill.findOne({ label: "SQL" });
      await StudentSkill.create({ userId: uid, skillId: sql!._id, state: "verified", source: "attestation" });

      expect(await Evidence.countDocuments({ userId: uid })).toBeGreaterThan(0);
      await revokeConsent(userId);

      expect(await Evidence.countDocuments({ userId: uid })).toBe(0);
      expect(await VivaSession.countDocuments({ userId: uid })).toBe(0);
      const githubSkills = await StudentSkill.find({ userId: uid, source: "github" });
      expect(githubSkills).toHaveLength(0);
      const tsAfter = await StudentSkill.findOne({ userId: uid, skillId: ts!._id });
      expect(tsAfter!.state).toBe("claimed");
      expect(tsAfter!.verifiedAt).toBeUndefined();
      expect((await StudentSkill.findOne({ userId: uid, skillId: sql!._id }))!.state).toBe("verified");

      const user = await User.findById(uid);
      expect(user!.consentRevokedAt).toBeInstanceOf(Date);
      expect(user!.consentAt).toBeUndefined();
      await expect(importRepos(mockOctokit("octo"), userId)).rejects.toMatchObject({ code: "consent_required" });
    });
  });
});
