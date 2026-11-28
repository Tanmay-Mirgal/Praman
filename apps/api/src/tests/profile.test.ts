import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../app";
import { Tenant } from "../db/models";
import { setOctokitFactory } from "../modules/github/octokit";
import { setChatFn } from "../ai/nvidia";
import { config } from "../config";
import { seedDatabase } from "../seed/seed";
import { loginAgent, makePdf, mockOctokit, newStudent } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
let tenantA: string;

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
});
afterAll(stopTestDb);
afterEach(() => {
  setOctokitFactory(null);
  setChatFn(null);
  config.aiCacheOnly = true;
});

const basics = (extra: object = {}) => ({
  name: "Test Student",
  collegeEmail: "test.student@college.edu",
  branch: "CSE",
  gradYear: 2026,
  targetRole: "Backend Developer",
  ...extra,
});

describe("onboarding wizard", () => {
  it("saves each step and resumes at the first missing one", async () => {
    const s = await newStudent(app, tenantA, "Resume Rina");
    let p = (await s.get("/api/me/profile")).body;
    expect(p.onboarding.step).toBe(1);

    p = (await s.put("/api/me/profile/basics").send(basics({ name: "Resume Rina" }))).body;
    expect(p.onboarding.step).toBe(2);

    // "refresh": a brand new request still lands on step 2 with the saved data
    p = (await s.get("/api/me/profile")).body;
    expect(p.onboarding.step).toBe(2);
    expect(p.user.targetRole).toBe("Backend Developer");

    await s.post("/api/me/onboarding/step").send({ step: 2 });
    await s.put("/api/me/profile/skills").send({ skills: [{ name: "node", category: "framework" }] });
    p = (await s.get("/api/me/profile")).body;
    expect(p.onboarding.step).toBe(4);
    expect(p.skills[0]).toMatchObject({ name: "Node.js", status: "self_declared" });
  });

  it("extracts editable suggestions from a PDF and keeps the confirmed subset only", async () => {
    const s = await newStudent(app, tenantA, "Pdf Priya");
    await s.put("/api/me/profile/basics").send(basics());
    const pdf = await makePdf([
      "Priya Sharma",
      "Skills",
      "Languages: JavaScript, Python",
      "Frameworks: React, Express",
      "Projects",
      "Expense Tracker",
      "- Built a React app with Express and MongoDB backend",
      "Achievements",
      "Smart India Hackathon finalist",
      "- Built a prototype in 36 hours with React",
    ]);
    const up = await s.post("/api/me/resume").set("Content-Type", "application/pdf").set("x-filename", "priya cv.pdf").send(pdf);
    expect(up.status).toBe(201);
    expect(up.body.resume.extraction).toBe("ok");

    const sug = (await s.get("/api/me/resume/suggestions")).body;
    expect(sug.available).toBe(true);
    const names = sug.skills.map((x: { name: string }) => x.name);
    expect(names).toEqual(expect.arrayContaining(["JavaScript", "React", "Express", "MongoDB"]));
    expect(sug.projects[0].title).toBe("Expense Tracker");
    expect(sug.achievements[0].kind).toBe("hackathon");

    // nothing is saved until the student confirms
    expect((await s.get("/api/me/profile")).body.skills).toHaveLength(0);

    // the student drops MongoDB and renames one skill; only that list is saved
    await s.put("/api/me/profile/skills").send({ skills: [{ name: "JavaScript" }, { name: "React" }, { name: "Expressjs" }] });
    const p = (await s.get("/api/me/profile")).body;
    expect(p.skills.map((x: { name: string }) => x.name)).toEqual(["JavaScript", "React", "Express"]);
  });

  it("keeps the PDF and allows manual entry when extraction fails; resume stays private", async () => {
    const s = await newStudent(app, tenantA, "Broken Bela");
    const bad = Buffer.from("%PDF-1.4\nthis is not a real pdf body");
    const up = await s.post("/api/me/resume").set("Content-Type", "application/pdf").send(bad);
    expect(up.status).toBe(201);
    expect(up.body.resume.extraction).not.toBe("ok");
    expect((await s.get("/api/me/resume/file")).status).toBe(200);
    expect((await s.get("/api/me/resume/suggestions")).body.available).toBe(false);

    // not a PDF at all is rejected
    expect((await s.post("/api/me/resume").set("Content-Type", "application/pdf").send(Buffer.from("hello"))).status).toBe(400);

    // another student, an unauthenticated visitor and another college's officer cannot read it
    const other = await newStudent(app, tenantA, "Other Omi");
    expect((await other.get("/api/me/resume/file")).status).toBe(404);
    expect((await request(app).get("/api/me/resume/file")).status).toBe(401);
    const officerB = await loginAgent(app, "officer.b@demo.test");
    expect((await officerB.get(`/api/officer/students/${s.id}/resume`)).status).toBe(404);
    const officerA = await loginAgent(app, "officer.a@demo.test");
    expect((await officerA.get(`/api/officer/students/${s.id}/resume`)).status).toBe(200);

    expect((await s.del("/api/me/resume")).status).toBe(200);
    expect((await s.get("/api/me/resume/file")).status).toBe(404);
  });

  it("shows plain skill labels with what supports them, and updates when evidence is removed", async () => {
    const s = await newStudent(app, tenantA, "Status Sam");
    await s.put("/api/me/profile/basics").send(basics());
    await s.put("/api/me/profile/skills").send({ skills: [{ name: "React" }, { name: "SQL" }] });
    await s.put("/api/me/profile/projects").send({ projects: [{ title: "Todo App", skills: ["React"], description: "", contribution: "all of it", link: "" }] });
    let p = (await s.get("/api/me/profile")).body;
    const react = p.skills.find((x: { name: string }) => x.name === "React");
    expect(react.status).toBe("evidence_linked");
    expect(react.support[0].label).toContain("Todo App");
    expect(p.skills.find((x: { name: string }) => x.name === "SQL").status).toBe("self_declared");

    await s.put("/api/me/profile/projects").send({ projects: [] });
    p = (await s.get("/api/me/profile")).body;
    expect(p.skills.find((x: { name: string }) => x.name === "React").status).toBe("self_declared");

    // only an officer can verify by hand
    const officerA = await loginAgent(app, "officer.a@demo.test");
    expect((await officerA.post(`/api/officer/students/${s.id}/skills/confirm`).send({ skill: "SQL", note: "Reviewed query samples" })).status).toBe(200);
    p = (await s.get("/api/me/profile")).body;
    expect(p.skills.find((x: { name: string }) => x.name === "SQL").status).toBe("verified");
    expect((await s.post(`/api/officer/students/${s.id}/skills/confirm`).send({ skill: "React" })).status).toBe(403);
  });
});

describe("GitHub repository selection", () => {
  const repos = [{ name: "my-api" }, { name: "old-project" }, { name: "forked-lib", fork: true }, { name: "their-repo", owner: "someone-else" }];

  it("lists only owned, non-fork repos with nothing selected, and requires consent", async () => {
    const octo = mockOctokit("gh-student", repos);
    setOctokitFactory(() => octo);
    const s = await newStudent(app, tenantA, "Git Gita", { github: "gh-student" });
    expect((await s.get("/api/github/repos")).body.error.code).toBe("consent_required");
    await s.post("/api/consent/grant").send({});
    const list = (await s.get("/api/github/repos")).body;
    expect(list.repos.map((r: { name: string }) => r.name)).toEqual(["my-api", "old-project"]);
    expect(list.repos[0]).toHaveProperty("description");
    expect(list.repos[0]).toHaveProperty("language");
    expect((await s.get("/api/me/profile")).body.projects).toHaveLength(0);
    // listing reads metadata only
    expect(octo.repos.getContent).not.toHaveBeenCalled();
    expect(octo.repos.listLanguages).not.toHaveBeenCalled();
  });

  it("imports only the selected repo and rejects forks and foreign repos on direct submission", async () => {
    const octo = mockOctokit("gh-two", repos);
    setOctokitFactory(() => octo);
    const s = await newStudent(app, tenantA, "Select Sia", { github: "gh-two" });
    await s.post("/api/consent/grant").send({});

    const ok = await s.post("/api/github/select").send({ repos: ["gh-two/my-api"] });
    expect(ok.status).toBe(201);
    const p = (await s.get("/api/me/profile")).body;
    expect(p.projects).toHaveLength(1);
    expect(p.projects[0].repo.fullName).toBe("gh-two/my-api");
    expect(octo.repos.listLanguages).toHaveBeenCalledTimes(1);
    // detected skills are suggestions only, not evidence
    expect(p.projects[0].repo.detectedSkills).toContain("Express");
    expect(p.projects[0].skills).toEqual([]);

    const fork = await s.post("/api/github/select").send({ repos: ["https://github.com/gh-two/forked-lib"] });
    expect(fork.status).toBe(422);
    expect(fork.body.error.code).toBe("repo_is_fork");
    const foreign = await s.post("/api/github/select").send({ repos: ["someone-else/their-repo"] });
    expect(foreign.status).toBe(403);
    expect(foreign.body.error.code).toBe("repo_not_owned");

    // the manual-project link path is validated the same way
    const viaLink = await s.put("/api/me/profile/projects").send({
      projects: [...p.projects, { title: "Sneaky", skills: [], link: "https://github.com/gh-two/forked-lib" }],
    });
    expect(viaLink.status).toBe(422);
    expect((await s.get("/api/me/profile")).body.projects).toHaveLength(1);

    // attach to an existing manual project instead of duplicating, then remove later
    const manual = await s.put("/api/me/profile/projects").send({
      projects: [...p.projects, { title: "Old Project Manual", skills: ["Python"], description: "from resume", link: "" }],
    });
    expect(manual.status).toBe(200);
    const manualId = manual.body.projects.find((x: { title: string }) => x.title === "Old Project Manual").id;
    const attach = await s.post("/api/github/select").send({ repos: ["gh-two/old-project"], attachToProjectId: manualId });
    expect(attach.status).toBe(201);
    const after = (await s.get("/api/me/profile")).body;
    expect(after.projects).toHaveLength(2);
    expect(after.projects.find((x: { id: string }) => x.id === manualId).repo.fullName).toBe("gh-two/old-project");

    const gone = await s.del(`/api/github/projects/${p.projects[0].id}/repo`);
    expect(gone.status).toBe(200);
    expect((await s.get("/api/me/profile")).body.projects).toHaveLength(1);
  });

  it("does not block students without GitHub", async () => {
    const s = await newStudent(app, tenantA, "No Git Noor");
    expect((await s.get("/api/github/repos")).body.error.code).toBe("github_not_connected");
    const link = await s.put("/api/me/profile/projects").send({ projects: [{ title: "Repo link", skills: [], link: "https://github.com/x/y" }] });
    expect(link.status).toBe(400);
    const ok = await s.put("/api/me/profile/projects").send({ projects: [{ title: "Weather App", skills: ["JavaScript"], link: "https://example.com/demo" }] });
    expect(ok.status).toBe(200);
  });
});

describe("roadmap", () => {
  async function finish(name: string, project: { title: string; skills: string[] }, skills: string[]) {
    const s = await newStudent(app, tenantA, name);
    await s.put("/api/me/profile/basics").send(basics({ name }));
    await s.post("/api/me/onboarding/step").send({ step: 2 });
    await s.put("/api/me/profile/skills").send({ skills: skills.map((n) => ({ name: n })) });
    await s.put("/api/me/profile/projects").send({ projects: [{ ...project, description: "", contribution: "I built it", link: "" }] });
    await s.put("/api/me/profile/achievements").send({ achievements: [] });
    await s.post("/api/me/onboarding/step").send({ step: 6 });
    return s;
  }

  it("is built from each student's own profile (no GitHub needed) and saved", async () => {
    const a = await finish("Alpha Ann", { title: "Orders API", skills: ["Node.js", "Express"] }, ["Node.js", "Express"]);
    const b = await finish("Beta Bo", { title: "Data Pipeline", skills: ["Python", "SQL"] }, ["Python", "SQL"]);
    expect((await a.get("/api/me/profile")).body.onboarding.step).toBe(7);

    const ra = (await a.post("/api/me/roadmap/generate").send({})).body.roadmap;
    const rb = (await b.post("/api/me/roadmap/generate").send({})).body.roadmap;
    expect(ra.status).toBe("ready");
    expect(ra.source).toBe("template"); // no AI key in tests: labelled honestly

    type M = { skill: string; evidenceState: string; whyItMatters: string; task: { title: string } };
    const skillsA = ra.milestones.map((m: M) => m.skill);
    const skillsB = rb.milestones.map((m: M) => m.skill);
    // A already shows Node/Express in a project: the database gap is anchored on A's own project
    const sqlA = ra.milestones.find((m: M) => m.skill === "SQL");
    expect(sqlA.evidenceState).toBe("no_evidence_yet");
    expect(sqlA.task.title).toContain("Orders API");
    expect(sqlA.whyItMatters).toContain("not that you lack the skill");
    expect(ra.milestones.some((m: M) => m.skill === "Node.js" && /^Learn/i.test(m.task.title))).toBe(false);
    // B shows SQL evidence but no Node/Express
    expect(skillsB).toContain("Node.js");
    expect(skillsA).not.toEqual(skillsB);
    expect(rb.milestones.find((m: M) => m.skill === "SQL")?.evidenceState).not.toBe("no_evidence_yet");

    const again = (await a.get("/api/me/roadmap")).body.roadmap;
    expect(again.milestones.map((m: { id: string }) => m.id)).toEqual(ra.milestones.map((m: { id: string }) => m.id));
    expect((await a.get("/api/me/profile")).body.onboarding.done).toBe(true);
  });

  it("keeps the profile on failure, offers a working retry, preserves progress on update", async () => {
    const s = await finish("Fail Fay", { title: "Shop API", skills: ["Express"] }, ["Express"]);
    config.aiCacheOnly = false; // exercise the live-model path with an injected model
    setChatFn(async () => {
      throw new Error("model down");
    });
    const fail = await s.post("/api/me/roadmap/generate").send({});
    expect(fail.status).toBe(502);
    const profile = (await s.get("/api/me/profile")).body;
    expect(profile.projects).toHaveLength(1);
    expect(profile.onboarding.roadmapStatus).toBe("failed");
    expect((await s.get("/api/me/roadmap")).body.roadmap.status).toBe("failed");

    setChatFn(async () =>
      JSON.stringify({
        summary: "ok",
        milestones: [
          {
            skill: "SQL",
            whyItMatters: "Backends query data.",
            evidenceIds: ["project:shop api", "project:invented one"],
            taskTitle: "Index a query in Shop API",
            deliverable: "EXPLAIN output",
            completionCheck: "Cost drops",
          },
        ],
      }),
    );
    const retry = await s.post("/api/me/roadmap/generate").send({});
    expect(retry.status).toBe(200);
    const rm = retry.body.roadmap;
    expect(rm.source).toBe("ai");
    expect(rm.milestones[0].evidenceUsed).toHaveLength(1); // the invented id was dropped
    expect(rm.milestones[0].evidenceUsed[0]).toContain("Shop API");
    expect((await s.get("/api/me/profile")).body.onboarding.done).toBe(true);

    await s.patch(`/api/me/roadmap/milestones/${rm.milestones[0].id}`).send({ done: true });
    expect((await s.get("/api/me/roadmap")).body.roadmap.updateAvailable).toBe(false);
    await s.put("/api/me/profile/skills").send({ skills: [{ name: "Express" }, { name: "SQL" }] });
    const upd = (await s.get("/api/me/roadmap")).body.roadmap;
    expect(upd.updateAvailable).toBe(true);
    const regenerated = (await s.post("/api/me/roadmap/generate").send({})).body.roadmap;
    expect(regenerated.milestones[0].done).toBe(true); // completed task for the same skill is preserved
    expect(regenerated.updateAvailable).toBe(false);
  });
});

describe("access control", () => {
  it("keeps students out of officer actions and officers out of other colleges", async () => {
    const s = await newStudent(app, tenantA, "Plain Pia");
    expect((await s.post("/api/drives").send({})).status).toBe(403);
    expect((await s.get("/api/officer/dashboard")).status).toBe(403);
    const officerA = await loginAgent(app, "officer.a@demo.test");
    expect((await officerA.get("/api/me/profile")).status).toBe(403);
    const officerB = await loginAgent(app, "officer.b@demo.test");
    expect((await officerB.get(`/api/officer/students/${s.id}`)).status).toBe(404);
    expect((await officerB.patch(`/api/officer/students/${s.id}/academics`).send({ cgpa: 9, backlogs: 0 })).status).toBe(404);
    const listB = (await officerB.get("/api/officer/students")).body.students as Array<{ id: string }>;
    expect(listB.some((x) => x.id === s.id)).toBe(false);
  });
});
