import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../app";
import { ApprovalItem, MockAttempt, Tenant, User } from "../db/models";
import { runWithTenant } from "../db/context";
import { seedDatabase } from "../seed/seed";
import { studentCookie } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
let tenantA: string;
let s1: { id: string; tenantId: string; name: string };
let s2: { id: string; tenantId: string; name: string };
let officer: ReturnType<typeof request.agent>;

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ studentsPerTenant: 12, reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
  await runWithTenant(tenantA, async () => {
    const mk = async (name: string) => {
      const u = await User.create({ role: "student", name, cgpa: 7, backlogs: 0, branch: "CSE", gender: "male", category: "general", batchYear: 2026 });
      return { id: String(u._id), tenantId: tenantA, name };
    };
    s1 = await mk("Mock One");
    s2 = await mk("Mock Two");
  });
  officer = request.agent(app);
  await officer.post("/api/auth/login").send({ email: "officer.a@demo.test", password: "demo1234" });
});
afterAll(stopTestDb);

const as = (u: typeof s1) => ({
  post: (url: string) => request(app).post(url).set("Cookie", studentCookie(u)),
  get: (url: string) => request(app).get(url).set("Cookie", studentCookie(u)),
});

describe("mock drive", () => {
  let attemptId: string;
  let ids1: string[];

  it("gives each student a different 30-question set and never leaks answers", async () => {
    const a = await as(s1).post("/api/mock/start").send({});
    expect(a.status).toBe(201);
    attemptId = a.body.attempt.id;
    ids1 = a.body.attempt.aptitude.map((q: { id: string }) => q.id);
    expect(ids1).toHaveLength(30);
    expect(JSON.stringify(a.body.attempt)).not.toContain("answerIndex");
    expect(a.body.attempt.machine).toHaveLength(2);

    const b = await as(s2).post("/api/mock/start").send({});
    const ids2 = b.body.attempt.aptitude.map((q: { id: string }) => q.id);
    expect(ids2).not.toEqual(ids1);
  });

  it("runs the three rounds, builds a report, and queues AI questions for officer review", async () => {
    const att = (await as(s1).get(`/api/mock/attempts/${attemptId}`)).body.attempt;
    const apt = await as(s1).post(`/api/mock/attempts/${attemptId}/aptitude`).send({ answers: att.aptitude.map(() => 0) });
    expect(apt.status).toBe(200);
    expect(apt.body.total).toBe(30);
    expect((await as(s1).post(`/api/mock/attempts/${attemptId}/aptitude`).send({ answers: [] })).status).toBe(409);

    const mach = await as(s1)
      .post(`/api/mock/attempts/${attemptId}/machine`)
      .send({ results: att.machine.map((m: { id: string; tests: unknown[] }) => ({ problemId: m.id, passed: 999 })) });
    expect(mach.body.score).toBe(20); // clamped to the real test count, 10 per problem

    const start = await as(s1).post(`/api/mock/attempts/${attemptId}/interview/start`).send({});
    expect(start.body.questions).toHaveLength(5);
    const pending = await runWithTenant(tenantA, async () => ApprovalItem.countDocuments({ kind: "interview_questions", status: "pending" }));
    expect(pending).toBeGreaterThan(0);

    const done = await as(s1)
      .post(`/api/mock/attempts/${attemptId}/interview`)
      .send({ answers: start.body.questions.map(() => "I built this feature myself, tested edge cases, and measured the trade-offs between speed and memory before choosing the design.") });
    expect(done.status).toBe(200);
    expect(done.body.report.total).toBe(30 + 20 + 25);
    expect(done.body.report.rounds.interview.score).toBeGreaterThan(0);
    expect(Array.isArray(done.body.report.marksLost)).toBe(true);
  });

  it("another student cannot read the attempt; officer sees reports and can curate the bank", async () => {
    expect((await as(s2).get(`/api/mock/attempts/${attemptId}`)).status).toBe(404);
    expect((await as(s1).get("/api/mock/bank")).status).toBe(403);

    const rep = await officer.get("/api/mock/reports");
    expect(rep.status).toBe(200);
    expect(rep.body.attempts).toBeGreaterThan(0);
    expect(rep.body.averages.overall).not.toBeNull();

    const add = await officer.post("/api/mock/bank").send({ topic: "sql", text: "Which keyword sorts rows?", options: ["ORDER BY", "GROUP BY", "SORT", "ARRANGE"], answerIndex: 0 });
    expect(add.status).toBe(201);
    const off = await officer.patch(`/api/mock/bank/${add.body.question._id}`).send({ status: "pending" });
    expect(off.body.question.status).toBe("pending");

    const review = await officer.get("/api/approvals?status=pending");
    const item = review.body.items.find((i: { kind: string }) => i.kind === "interview_questions");
    expect(item).toBeTruthy();
    expect((await officer.post(`/api/approvals/${item._id}/decide`).send({ approve: true })).status).toBe(200);
    const a = await runWithTenant(tenantA, async () => MockAttempt.findById(attemptId).lean());
    expect(a?.interview?.reviewStatus).toBe("approved");
  });

  it("learning path turns weak mock topics into evidence-producing tasks", async () => {
    const lp = await as(s1).get("/api/me/learning-path");
    expect(lp.status).toBe(200);
    expect(lp.body.latestMock.percent).toBeGreaterThanOrEqual(0);
    expect(lp.body.tasks.some((t: { kind: string }) => t.kind === "mock")).toBe(true);
    expect(lp.body.tasks.at(-1).kind).toBe("retake");
  });
});
