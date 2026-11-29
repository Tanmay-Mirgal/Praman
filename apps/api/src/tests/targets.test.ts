import { describe, expect, it } from "vitest";
import { runWithTenant } from "../db/context";
import { Drive, SkillTest, Tenant } from "../db/models";
import { loginAgent } from "./helpers";
import { useMockHarness } from "./aimockHarness";

const h = useMockHarness();
const DAY = 864e5;
const drive = (o: Record<string, unknown>) => h.inTenant(() => Drive.create({ roleTitle: "SDE", status: "published", deadline: new Date(Date.now() + 7 * DAY), requiredSkills: ["React"], preferredSkills: [], ...o }));
async function learner(name: string, skills = ["React", "SQL"]) {
  const s = await h.student(name);
  await s.put("/api/me/profile/basics").send({ name, collegeEmail: `${name.toLowerCase().replace(/[^a-z]/g, "")}@college.edu`, branch: "CSE", gradYear: 2026, targetRole: "Full-Stack Developer" });
  await s.put("/api/me/profile/skills").send({ skills: skills.map((n) => ({ name: n })) });
  return s;
}
const pass = (userId: string, skill: string, days = 5) => h.inTenant(() => SkillTest.create({ userId, skill, status: "passed", correct: 9, total: 10, percent: 90, completedAt: new Date(Date.now() - days * DAY), expiresAt: new Date() }));
const targets = async (s: Awaited<ReturnType<typeof learner>>) => (await s.get("/api/me/targets")).body.companies as Array<{ company: string; driveId: string; roleTitle: string; score: number; bucket: string; otherDrives: number; gap: Record<string, unknown> }>;

describe("target companies", () => {
  it("ranks companies by the same match score the drives list shows, with a gap breakdown", async () => {
    const d = await drive({ company: "FitCo", requiredSkills: ["React", "SQL", "Docker"] });
    const s = await learner("Fit Fia");
    await pass(s.id, "React");
    const rows = await targets(s);
    const mine = rows.find((r) => r.driveId === String(d._id))!;
    const listed = ((await s.get("/api/me/drives")).body.drives as Array<{ id: string; match: { score: number; bucket: string } }>).find((x) => x.id === String(d._id))!;
    expect(mine.score).toBe(listed.match.score);
    expect(mine.bucket).toBe(listed.match.bucket);
    expect(mine.gap).toMatchObject({ verified: ["React"], claimed: ["SQL"], missing: ["Docker"], requiredVerified: 1, requiredTotal: 3, nextStep: { skill: "SQL", action: "verify" } });
  });

  it("shows a lapsed proof as expired, apart from missing", async () => {
    await drive({ company: "LapseCo", requiredSkills: ["SQL"] });
    const s = await learner("Lapse Lou");
    await pass(s.id, "SQL", 400);
    const row = (await targets(s)).find((r) => r.company === "LapseCo")!;
    expect(row.gap).toMatchObject({ expired: ["SQL"], missing: [], nextStep: { skill: "SQL", action: "refresh" } });
  });

  it("lists one entry per company (its best drive) and leaves out closed and draft drives", async () => {
    await drive({ company: "TwoCo", roleTitle: "Easy", requiredSkills: ["React"] });
    await drive({ company: "TwoCo", roleTitle: "Hard", requiredSkills: ["Haskell"] });
    await drive({ company: "GoneCo", deadline: new Date(Date.now() - DAY) });
    await drive({ company: "DraftCo", status: "draft" });
    const s = await learner("Pick Pam");
    await pass(s.id, "React");
    const rows = await targets(s);
    const two = rows.filter((r) => r.company === "TwoCo");
    expect(two).toHaveLength(1);
    expect(two[0]).toMatchObject({ roleTitle: "Easy", otherDrives: 1 });
    expect(rows.some((r) => ["GoneCo", "DraftCo"].includes(r.company))).toBe(false);
  });

  it("is empty, not an error, when no drive is open", async () => {
    const tenantB = String((await Tenant.findOne({ name: "Demo College B" }))!._id);
    await runWithTenant(tenantB, async () => await Drive.deleteMany({}));
    const s = await h.studentB("Empty Eli");
    expect((await s.get("/api/me/targets")).body.companies).toEqual([]);
  });

  it("another college's student sees none of this college's drives; officers are refused", async () => {
    await drive({ company: "OnlyACo" });
    const b = await h.studentB("Other Ola");
    expect((await targets(b)).some((r) => r.company === "OnlyACo")).toBe(false);
    const officer = await loginAgent(h.app, "officer.a@demo.test");
    expect((await officer.get("/api/me/targets")).status).toBe(403);
  });
});
