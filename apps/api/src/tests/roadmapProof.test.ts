import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { runWithTenant } from "../db/context";
import { Drive, Roadmap, Tenant } from "../db/models";
import { setOctokitFactory } from "../modules/github/octokit";
import { seedDatabase } from "../seed/seed";
import { mockOctokit, newStudent } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
let tenantA: string;
let tenantB: string;
beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
  tenantB = String((await Tenant.findOne({ name: "Demo College B" }))!._id);
});
afterAll(stopTestDb);
afterEach(() => setOctokitFactory(null));

type S = Awaited<ReturnType<typeof newStudent>>;
const inTenant = <T>(id: string, fn: () => PromiseLike<T>) => runWithTenant(id, async () => await fn());
async function learner(name: string, o: { github?: string; consent?: boolean; tenant?: string } = {}) {
  const s = await newStudent(app, o.tenant ?? tenantA, name, o.github ? { github: o.github } : {});
  await s.put("/api/me/profile/basics").send({ name, collegeEmail: `${name.replace(/\s+/g, ".").toLowerCase()}@college.edu`, branch: "CSE", gradYear: 2026, targetRole: "Backend Developer" });
  await s.put("/api/me/profile/skills").send({ skills: [{ name: "Node.js" }] });
  if (o.consent !== false && o.github) await s.post("/api/consent/grant").send({});
  return s;
}
/** A saved roadmap with one milestone for `skill`, written directly so the test does not depend on the generator. */
async function roadmapWith(s: S, skill: string, tenant = tenantA) {
  const r = await inTenant(tenant, () => Roadmap.create({ userId: s.id, status: "ready", targetRole: "Backend Developer", milestones: [{ key: skill.toLowerCase(), skill, evidenceState: "no_evidence_yet", whyItMatters: "x", completionCheck: "y", task: { title: "t", deliverable: "d" } }] }));
  return String(r.milestones[0]._id);
}
const skill = async (s: S, name: string) => ((await s.get("/api/me/profile")).body.skills as Array<{ name: string; tier: string; status: string; evidences: Array<{ source: string; label: string }> }>).find((x) => x.name === name);
const submit = (s: S, id: string, repoFullName: string) => s.post(`/api/me/roadmap/milestones/${id}/proof`).send({ repoFullName });

describe("roadmap milestone proof", () => {
  it("ticking the box alone never creates proof", async () => {
    const s = await learner("Tick Tia");
    const id = await roadmapWith(s, "Express");
    expect((await s.patch(`/api/me/roadmap/milestones/${id}`).send({ done: true })).status).toBe(200);
    expect(await skill(s, "Express")).toBeUndefined(); // not even listed
    const m = (await s.get("/api/me/roadmap")).body.roadmap.milestones[0];
    expect(m).toMatchObject({ done: true, proof: null });
  });

  it("a request body cannot smuggle proof in through the tick endpoint", async () => {
    const s = await learner("Smuggle Sid");
    const id = await roadmapWith(s, "Express");
    await s.patch(`/api/me/roadmap/milestones/${id}`).send({ done: true, proof: { repoFullName: "me/api", kind: "github" } });
    expect((await s.get("/api/me/roadmap")).body.roadmap.milestones[0].proof).toBeNull();
  });

  it("a validated repository that uses the skill makes it project-backed, never verified, and lists the evidence", async () => {
    setOctokitFactory(() => mockOctokit("gh-rm1", [{ name: "my-api" }]));
    const s = await learner("Proof Pat", { github: "gh-rm1" });
    const id = await roadmapWith(s, "Express");
    const r = await submit(s, id, "gh-rm1/my-api");
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.roadmap.milestones[0]).toMatchObject({ done: true, proof: { kind: "github", repoFullName: "gh-rm1/my-api" } });
    const express = (await skill(s, "Express"))!;
    expect(express.tier).toBe("project_backed");
    expect(express.status).not.toBe("verified");
    expect(express.evidences[0]).toMatchObject({ source: "roadmap_project" });
  });

  it("a repository that does not use the skill gives no proof", async () => {
    setOctokitFactory(() => mockOctokit("gh-rm2", [{ name: "my-api" }]));
    const s = await learner("Wrong Wes", { github: "gh-rm2" });
    const id = await roadmapWith(s, "Redis");
    const r = await submit(s, id, "gh-rm2/my-api");
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("proof_rejected");
    expect((await s.get("/api/me/roadmap")).body.roadmap.milestones[0]).toMatchObject({ done: false, proof: null });
    expect(await skill(s, "Redis")).toBeUndefined();
  });

  it("forks and other people's repositories are refused", async () => {
    setOctokitFactory(() => mockOctokit("gh-rm3", [{ name: "forked", fork: true }, { name: "theirs", owner: "someone-else" }]));
    const s = await learner("Fork Fay", { github: "gh-rm3" });
    const id = await roadmapWith(s, "Express");
    expect((await submit(s, id, "gh-rm3/forked")).status).toBe(422);
    expect((await submit(s, id, "someone-else/theirs")).status).toBe(403);
  });

  it("needs a connected GitHub account and consent", async () => {
    const plain = await learner("Nogit Nia");
    expect((await submit(plain, await roadmapWith(plain, "Express"), "a/b")).body.error.code).toBe("github_not_connected");
    setOctokitFactory(() => mockOctokit("gh-rm4", [{ name: "my-api" }]));
    const noConsent = await learner("Noconsent Ned", { github: "gh-rm4", consent: false });
    expect((await submit(noConsent, await roadmapWith(noConsent, "Express"), "gh-rm4/my-api")).body.error.code).toBe("consent_required");
  });

  it("only the owner of a milestone can submit for it, across colleges too", async () => {
    setOctokitFactory(() => mockOctokit("gh-rm5", [{ name: "my-api" }]));
    const a = await learner("Owner Olu", { github: "gh-rm5" });
    const id = await roadmapWith(a, "Express");
    const b = await learner("Other Ola", { github: "gh-rm5", tenant: tenantB });
    expect((await submit(b, id, "gh-rm5/my-api")).status).toBe(404);
    const sameCollege = await learner("Peer Pia", { github: "gh-rm5" });
    expect((await submit(sameCollege, id, "gh-rm5/my-api")).status).toBe(404);
  });

  it("older roadmaps without proof still load", async () => {
    const s = await learner("Legacy Lee");
    await roadmapWith(s, "Express");
    const rm = (await s.get("/api/me/roadmap")).body.roadmap;
    expect(rm.milestones[0].proof).toBeNull();
  });
});

describe("roadmap ordering from gaps", () => {
  it("regenerating puts the skill an open drive needs first", async () => {
    const s = await learner("Order Ora");
    const first = (await s.post("/api/me/roadmap/generate").send({})).body.roadmap.milestones as Array<{ skill: string }>;
    expect(first.length).toBeGreaterThan(2);
    const target = first[first.length - 1].skill;
    // Several drives need it, so it outranks whatever the seeded drives ask for.
    for (let i = 0; i < 6; i++) await inTenant(tenantA, () => Drive.create({ company: `NeedCo${i}`, roleTitle: "SDE", status: "published", deadline: new Date(Date.now() + 7 * 864e5), requiredSkills: [target], preferredSkills: [] }));
    const again = (await s.post("/api/me/roadmap/generate").send({})).body.roadmap.milestones as Array<{ skill: string }>;
    expect(again[0].skill).toBe(target);
    expect(again.map((m) => m.skill).sort()).toEqual(first.map((m) => m.skill).sort()); // reordered, nothing added or lost
  });
});
