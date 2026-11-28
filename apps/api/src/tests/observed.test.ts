import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../app";
import { Skill, StudentSkill, Tenant, User } from "../db/models";
import { runWithTenant } from "../db/context";
import { canTransition } from "../modules/skills/stateMachine";
import { grantConsent } from "../modules/consent/service";
import { importRepos } from "../modules/github/service";
import { seedDatabase } from "../seed/seed";
import { mockOctokit, studentCookie } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
let tenantId: string;
let user: { id: string; tenantId: string; name: string };

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ studentsPerTenant: 2, reset: true });
  tenantId = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
  await runWithTenant(tenantId, async () => {
    const u = await User.create({ role: "student", name: "Obs Student", githubLogin: "octo", githubId: 4242 });
    user = { id: String(u._id), tenantId, name: "Obs Student" };
    await grantConsent(user.id);
    await importRepos(mockOctokit("octo"), user.id);
  });
});
afterAll(stopTestDb);

describe("observed state + confidence", () => {
  it("transition table: observed sits between claimed and evidence_linked and never skips to verified", () => {
    expect(canTransition("claimed", "observed")).toBe(true);
    expect(canTransition("observed", "evidence_linked")).toBe(true);
    expect(canTransition("observed", "verified")).toBe(false);
    expect(canTransition("observed", "verified", { attested: true })).toBe(true);
    expect(canTransition("verified", "observed")).toBe(false);
  });

  it("a language GitHub reports without authored files becomes observed, not evidence_linked", async () => {
    await runWithTenant(tenantId, async () => {
      const py = await StudentSkill.findOne({ userId: user.id, skillId: (await Skill.findOne({ label: "Python" }))!._id });
      expect(py?.state).toBe("observed");
      const ts = await StudentSkill.findOne({ userId: user.id, skillId: (await Skill.findOne({ label: "TypeScript" }))!._id });
      expect(ts?.state).toBe("evidence_linked");
    });
  });

  it("linked skills carry a confidence score with a factor breakdown; observed ones do not", async () => {
    const r = await request(app).get("/api/me/skills").set("Cookie", studentCookie(user));
    const ts = r.body.skills.find((s: { label: string }) => s.label === "TypeScript");
    expect(ts.confidence).toBeGreaterThan(0.3);
    expect(ts.confidenceFactors).toHaveLength(6);
    const py = r.body.skills.find((s: { label: string }) => s.label === "Python");
    expect(py.state).toBe("observed");
    expect(py.confidence).toBeNull();
  });

  it("explain text for an observed skill says it does not count toward eligibility", async () => {
    const r = await request(app).get("/api/me/skills").set("Cookie", studentCookie(user));
    const py = r.body.skills.find((s: { label: string }) => s.label === "Python");
    const ex = await request(app).get(`/api/skills/${py.id}/explain`).set("Cookie", studentCookie(user));
    expect(ex.body.explanation).toMatch(/observed/);
    expect(ex.body.explanation).toMatch(/do not count/);
  });
});
