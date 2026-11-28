import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { Tenant } from "../db/models";
import { setChatFn } from "../ai/nvidia";
import { config } from "../config";
import { seedDatabase } from "../seed/seed";
import { newStudent } from "./helpers";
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
  setChatFn(null);
  config.aiCacheOnly = true;
});

/** A mock model. The correct option always starts with "RIGHT", so the test can answer without seeing the key. */
function useModel() {
  config.aiCacheOnly = false;
  setChatFn(async (prompt) => {
    const paper = /Paper number (\d+)/.exec(prompt.user)?.[1] ?? "0";
    return JSON.stringify({
      questions: Array.from({ length: 10 }, (_, i) => ({
        text: `Paper ${paper} question ${i + 1}: which statement about this skill is true?`,
        options: [`RIGHT ${i}`, `wrong a ${i}`, `wrong b ${i}`, `wrong c ${i}`],
        answerIndex: 0,
        explanation: "Because it is.",
      })),
    });
  });
}

type Q = { text: string; options: string[] };
const rightAnswers = (qs: Q[]) => qs.map((q) => q.options.findIndex((o) => o.startsWith("RIGHT")));
const wrongAnswers = (qs: Q[]) => qs.map((q) => q.options.findIndex((o) => !o.startsWith("RIGHT")));

async function student(name: string) {
  const s = await newStudent(app, tenantA, name);
  await s.put("/api/me/profile/basics").send({ name, collegeEmail: `${name.replace(/\s+/g, ".").toLowerCase()}@college.edu`, branch: "CSE", gradYear: 2026, targetRole: "Backend Developer" });
  await s.put("/api/me/profile/skills").send({ skills: [{ name: "SQL" }] });
  return s;
}

describe("skill tests and badges", () => {
  it("passing at 80%+ verifies the skill, earns a badge and needs no project", async () => {
    useModel();
    const s = await student("Tess One");
    const before = (await s.get("/api/me/profile")).body.skills.find((x: { name: string }) => x.name === "SQL");
    expect(before.status).toBe("self_declared");

    const start = (await s.post("/api/me/skill-tests/start").send({ skill: "SQL" })).body;
    expect(start.questions).toHaveLength(10);
    expect(JSON.stringify(start)).not.toContain("answerIndex"); // the key never reaches the browser during the test
    expect(JSON.stringify(start)).not.toContain("explanation");

    const done = (await s.post(`/api/me/skill-tests/${start.id}/submit`).send({ answers: rightAnswers(start.questions) })).body;
    expect(done).toMatchObject({ status: "passed", percent: 100, passPercent: 80 });
    expect(done.review[0]).toHaveProperty("answerIndex"); // answers are shown only after it ends

    const after = (await s.get("/api/me/profile")).body.skills.find((x: { name: string }) => x.name === "SQL");
    expect(after.status).toBe("verified");
    expect(after.support.some((x: { label: string }) => x.label.startsWith("Skill test passed"))).toBe(true);
    const badges = (await s.get("/api/me/badges")).body;
    expect(badges.total).toBe(1);
    expect(badges.badges[0]).toMatchObject({ skill: "SQL", percent: 100 });
  });

  it("below 80% fails, and the retest has new questions", async () => {
    useModel();
    const s = await student("Tess Two");
    const first = (await s.post("/api/me/skill-tests/start").send({ skill: "SQL" })).body;
    // 7 of 10 right = 70%, below the pass mark
    const answers = rightAnswers(first.questions).map((a: number, i: number) => (i < 7 ? a : wrongAnswers(first.questions)[i]));
    const res = (await s.post(`/api/me/skill-tests/${first.id}/submit`).send({ answers })).body;
    expect(res).toMatchObject({ status: "failed", percent: 70 });
    expect((await s.get("/api/me/profile")).body.skills.find((x: { name: string }) => x.name === "SQL").status).toBe("self_declared");
    expect((await s.get("/api/me/badges")).body.total).toBe(0);

    const retest = (await s.post("/api/me/skill-tests/start").send({ skill: "SQL" })).body;
    expect(retest.questions.map((q: Q) => q.text)).not.toEqual(first.questions.map((q: Q) => q.text));
    expect(retest.attemptNo).toBe(2);
  });

  it("leaving full screen or switching tab ends the attempt for good", async () => {
    useModel();
    const s = await student("Tess Three");
    const t = (await s.post("/api/me/skill-tests/start").send({ skill: "SQL" })).body;
    expect((await s.post(`/api/me/skill-tests/${t.id}/violation`).send({ reason: "tab_hidden" })).body.status).toBe("violated");
    const late = await s.post(`/api/me/skill-tests/${t.id}/submit`).send({ answers: rightAnswers(t.questions) });
    expect(late.status).toBe(409); // even perfect answers sent afterwards do not count
    expect(late.body.error.code ?? late.body.code).toBe("test_ended");
    expect((await s.get("/api/me/badges")).body.total).toBe(0);
  });

  it("a skill that was not on the profile is added and verified when the test is passed", async () => {
    useModel();
    const s = await student("Tess Four");
    const t = (await s.post("/api/me/skill-tests/start").send({ skill: "Docker" })).body;
    expect((await s.post(`/api/me/skill-tests/${t.id}/submit`).send({ answers: rightAnswers(t.questions) })).body.status).toBe("passed");
    const docker = (await s.get("/api/me/profile")).body.skills.find((x: { name: string }) => x.name === "Docker");
    expect(docker.status).toBe("verified");
  });

  it("writes the paper ahead of time, keeps code in its own field and repairs escaped line breaks", async () => {
    config.aiCacheOnly = false;
    let calls = 0;
    setChatFn(async () => {
      calls++;
      return JSON.stringify({
        questions: Array.from({ length: 10 }, (_, i) => ({
          text: `Question ${i + 1}: what is the order of output?`,
          code: "console.log('1');\\nsetTimeout(() => console.log('2'), 0);\\nconsole.log('3');", // double-escaped, as some models return it
          options: [`RIGHT ${i}`, `wrong a ${i}`, `wrong b ${i}`, `wrong c ${i}`],
          answerIndex: 0,
          explanation: "Timers run after the current code.",
        })),
      });
    });
    const s = await student("Tess Six");
    expect((await s.post("/api/me/skill-tests/prepare").send({ skill: "JavaScript" })).status).toBe(202);
    const start = (await s.post("/api/me/skill-tests/start").send({ skill: "JavaScript" })).body;
    expect(calls).toBe(1); // "start" used the prepared paper instead of asking the model again
    expect(start.questions[0].code.split("\n")).toHaveLength(3);
    expect(start.questions[0].code).not.toContain("\\n");
    expect(start.questions[0].text).not.toContain("console.log"); // code is not mixed into the question text
    const done = (await s.post(`/api/me/skill-tests/${start.id}/submit`).send({ answers: rightAnswers(start.questions) })).body;
    expect(done.status).toBe("passed");
    expect(done.review[0].code).toContain("setTimeout");
  });

  it("is refused with a clear message when no model is connected, and for unknown skills", async () => {
    const s = await student("Tess Five");
    const off = await s.post("/api/me/skill-tests/start").send({ skill: "Docker" }); // cache-only mode, no model
    expect(off.status).toBe(503);
    useModel();
    expect((await s.post("/api/me/skill-tests/start").send({ skill: "Underwater basket weaving" })).status).toBe(400);
  });
});
