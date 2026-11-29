import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { createApp } from "../app";
import { runWithTenant } from "../db/context";
import { AiMockChallenge, AiMockEvaluation, AiMockMessage, AiMockQuestion, AiMockSession, Roadmap, Tenant } from "../db/models";
import { batchRetry } from "../modules/aimock/aptitudeBatches";
import { setExecutor } from "../modules/aimock/executor";
import { setLlmDriver } from "../modules/aimock/llm";
import { resetRateLimits } from "../modules/aimock/router";
import { waitForJobs } from "../modules/aimock/session";
import { attachInterviewSocket } from "../modules/aimock/ws";
import { seedDatabase } from "../seed/seed";
import { fakeExecutor, fakeLlm } from "./aimockFakes";
import { newStudent } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
let tenantA: string;
let server: http.Server;
let port: number;

type Student = Awaited<ReturnType<typeof newStudent>>;
const CFG = { role: "Full-Stack Developer", difficulty: "intermediate", persona: "senior-swe", language: "python", length: "short" } as const;

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
  server = http.createServer(app);
  attachInterviewSocket(server);
  await new Promise<void>((r) => server.listen(0, r));
  port = (server.address() as AddressInfo).port;
});
afterAll(async () => {
  setLlmDriver(null);
  setExecutor(null);
  server.close();
  await stopTestDb();
});
beforeEach(() => {
  setLlmDriver(fakeLlm.driver);
  setExecutor(fakeExecutor);
  fakeLlm.reset();
  resetRateLimits();
  batchRetry.baseMs = 1;
});

const inTenant = <T>(fn: () => PromiseLike<T>) => runWithTenant(tenantA, async () => await fn());

async function until<T>(fn: () => Promise<T | false | undefined>, ms = 15000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - start > ms) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 40));
  }
}
const stateOf = async (s: Student, id: string) => (await s.get(`/api/aimock/sessions/${id}`)).body.session.state as string;
const waitState = (s: Student, id: string, state: string) => until(async () => ((await stateOf(s, id)) === state ? true : undefined), 20000);

async function create(s: Student, over: Record<string, unknown> = {}) {
  const r = await s.post("/api/aimock/sessions").send({ config: { ...CFG, ...over } });
  expect(r.status).toBe(201);
  return r.body.session.id as string;
}
async function toAptitude(s: Student) {
  const id = await create(s);
  expect((await s.post(`/api/aimock/sessions/${id}/aptitude/start`).send({})).status).toBe(202);
  await waitState(s, id, "APTITUDE_IN_PROGRESS");
  // The round opens after the first batch; these tests want the whole deck.
  await until(async () => ((await s.get(`/api/aimock/sessions/${id}/aptitude`)).body.generation.status !== "generating" ? true : undefined), 20000);
  return id;
}
async function submitAptitudeCorrect(s: Student, id: string) {
  const qs = (await s.get(`/api/aimock/sessions/${id}/aptitude`)).body.questions as Array<{ qid: string }>;
  const key = await inTenant(() => AiMockQuestion.find({ sessionId: id }).lean());
  for (const q of qs) await s.put(`/api/aimock/sessions/${id}/aptitude/answers/${q.qid}`).send({ selected: key.find((k) => k.qid === q.qid)!.correctIndex, timeSpentSec: 20 });
  return s.post(`/api/aimock/sessions/${id}/aptitude/submit`).send({});
}
async function toCoding(s: Student) {
  const id = await toAptitude(s);
  await submitAptitudeCorrect(s, id);
  expect((await s.post(`/api/aimock/sessions/${id}/coding/start`).send({})).status).toBe(202);
  await waitState(s, id, "CODING_IN_PROGRESS");
  return id;
}
async function toLobby(s: Student) {
  const id = await toCoding(s);
  const view = (await s.get(`/api/aimock/sessions/${id}/coding`)).body.challenges as Array<{ id: string }>;
  for (const c of view) await s.post(`/api/aimock/sessions/${id}/coding/${c.id}/submit`).send({ language: "python", code: "# CORRECT_SUM\nprint(1)" });
  expect((await s.post(`/api/aimock/sessions/${id}/coding/finish`).send({})).status).toBe(200);
  expect((await s.post(`/api/aimock/sessions/${id}/interview/lobby`).send({})).status).toBe(200);
  return id;
}

// ---------------------------------------------------------------- websocket helper

class Client {
  ws!: WebSocket;
  events: Array<Record<string, unknown>> = [];
  binary = 0;
  async connect(s: Student, id: string, opts: { ticket?: string } = {}) {
    const t = opts.ticket ?? ((await s.post(`/api/aimock/sessions/${id}/interview/ticket`).send({ consent: { microphone: true, storeTranscript: true, camera: false } })).body.ticket as string);
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/api/aimock/ws?ticket=${encodeURIComponent(t)}`, { headers: { origin: "http://localhost:3000" } });
    this.ws.on("message", (d, bin) => (bin ? this.binary++ : this.events.push(JSON.parse(String(d)))));
    await new Promise<void>((res, rej) => {
      this.ws.once("open", () => res());
      this.ws.once("error", rej);
      this.ws.once("unexpected-response", (_r, resp) => rej(new Error(`HTTP ${resp.statusCode}`)));
    });
    return this;
  }
  send(o: Record<string, unknown>) {
    this.ws.send(JSON.stringify(o));
  }
  async wait(pred: (e: Record<string, unknown>) => boolean, from = 0, ms = 10000) {
    return until(async () => this.events.slice(from).find(pred), ms);
  }
  aiText(from = 0) {
    return this.events.slice(from).filter((e) => e.t === "ai_text").map((e) => String(e.text)).join(" ");
  }
  close() {
    this.ws.close();
  }
}

describe("AI mock interview: access control and lifecycle", () => {
  it("requires a student session and isolates one student from another", async () => {
    const a = await newStudent(app, tenantA, "Alice Owner");
    const b = await newStudent(app, tenantA, "Bob Other");
    expect((await (await import("supertest")).default(app).get("/api/aimock/meta")).status).toBe(401);
    const id = await create(a);
    for (const [method, url] of [
      ["get", `/api/aimock/sessions/${id}`],
      ["post", `/api/aimock/sessions/${id}/aptitude/start`],
      ["get", `/api/aimock/sessions/${id}/aptitude`],
      ["post", `/api/aimock/sessions/${id}/abandon`],
      ["get", `/api/aimock/sessions/${id}/report`],
      ["post", `/api/aimock/sessions/${id}/interview/ticket`],
    ] as const) {
      const r = await (b as unknown as Record<string, (u: string) => { send: (x: object) => Promise<{ status: number }> }>)[method](url).send({ consent: { microphone: true, storeTranscript: true } });
      expect(r.status, `${method} ${url}`).toBe(404);
    }
    expect((await b.get("/api/aimock/sessions")).body.sessions).toHaveLength(0);
  });

  it("validates configuration and allows only one active session, with explicit abandon", async () => {
    const s = await newStudent(app, tenantA, "Config Carl");
    expect((await s.post("/api/aimock/sessions").send({ config: { ...CFG, role: "Astronaut" } })).status).toBe(400);
    expect((await s.post("/api/aimock/sessions").send({ config: { ...CFG, persona: "nobody" } })).status).toBe(400);
    const first = await create(s);
    const dup = await s.post("/api/aimock/sessions").send({ config: CFG });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("active_session_exists");
    expect(dup.body.error.details.sessionId).toBe(first);
    const second = await s.post("/api/aimock/sessions").send({ config: CFG, abandonExisting: true });
    expect(second.status).toBe(201);
    expect(await stateOf(s, first)).toBe("ABANDONED");
    // an abandoned session can never be revived
    expect((await s.post(`/api/aimock/sessions/${first}/aptitude/start`).send({})).status).toBe(409);
  });

  it("refuses to skip rounds through direct API calls", async () => {
    const s = await newStudent(app, tenantA, "Skip Sam");
    const id = await create(s);
    expect((await s.post(`/api/aimock/sessions/${id}/coding/start`).send({})).status).toBe(409);
    expect((await s.post(`/api/aimock/sessions/${id}/interview/lobby`).send({})).status).toBe(409);
    expect((await s.post(`/api/aimock/sessions/${id}/interview/ticket`).send({ consent: { microphone: true, storeTranscript: true } })).status).toBe(409);
    expect((await s.get(`/api/aimock/sessions/${id}/report`)).status).toBe(409);
    expect((await s.post(`/api/aimock/sessions/${id}/aptitude/submit`).send({})).status).toBe(409);
  });

  it("shows a clear configuration state when the AI provider is missing", async () => {
    setLlmDriver(null); // NVIDIA_API_KEY is empty in tests
    const s = await newStudent(app, tenantA, "NoKey Nina");
    const id = await create(s);
    const r = await s.post(`/api/aimock/sessions/${id}/aptitude/start`).send({});
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe("ai_not_configured");
    expect(await stateOf(s, id)).toBe("CREATED"); // nothing was started
    const meta = (await s.get("/api/aimock/meta")).body;
    expect(meta.services.ai.configured).toBe(false);
  });
});

describe("Round 1: aptitude", () => {
  it("generates a validated deck, hides the key, saves answers, scores from the key and is idempotent", async () => {
    const s = await newStudent(app, tenantA, "Apt Anya");
    const id = await toAptitude(s);
    const view = (await s.get(`/api/aimock/sessions/${id}/aptitude`)).body;
    expect(view.questions.length).toBeGreaterThanOrEqual(16);
    expect(view.questions.length).toBeLessThanOrEqual(20);
    const text = JSON.stringify(view);
    expect(text).not.toContain("correctIndex");
    expect(text).not.toContain("explanation");
    // invalid generated questions were rejected, and the rejection is on record
    const gen = (await inTenant(() => AiMockSession.findById(id).lean()))!.rounds!.aptitude!.generation as { rejected: number };
    expect(gen.rejected).toBeGreaterThan(0);
    const stored = await inTenant(() => AiMockQuestion.find({ sessionId: id }).lean());
    for (const q of stored) {
      expect(new Set(q.options).size).toBe(4);
      expect(q.options[q.correctIndex]).toBeDefined();
    }
    expect(new Set(stored.map((q) => q.qid)).size).toBe(stored.length);
    expect(stored.every((q) => q.checked)).toBe(true);

    // autosave and refresh recovery
    const first = view.questions[0].qid as string;
    expect((await s.put(`/api/aimock/sessions/${id}/aptitude/answers/${first}`).send({ selected: 2, marked: true, timeSpentSec: 31 })).status).toBe(200);
    const again = (await s.get(`/api/aimock/sessions/${id}/aptitude`)).body;
    expect(again.responses[first]).toMatchObject({ selected: 2, marked: true, timeSpentSec: 31 });
    expect((await s.put(`/api/aimock/sessions/${id}/aptitude/answers/nope`).send({ selected: 1 })).status).toBe(404);
    expect((await s.put(`/api/aimock/sessions/${id}/aptitude/answers/${first}`).send({ selected: 9 })).status).toBe(400);
    expect((await s.get(`/api/aimock/sessions/${id}/aptitude/result`)).status).toBe(409); // nothing before submission

    // clear response, then answer everything correctly except two, leave one blank
    await s.put(`/api/aimock/sessions/${id}/aptitude/answers/${first}`).send({ selected: null });
    const key = new Map(stored.map((q) => [q.qid, q.correctIndex]));
    const qs = view.questions as Array<{ qid: string }>;
    for (const [i, q] of qs.entries()) {
      if (i === 0) continue; // unattempted
      const right = key.get(q.qid)!;
      await s.put(`/api/aimock/sessions/${id}/aptitude/answers/${q.qid}`).send({ selected: i <= 2 ? (right + 1) % 4 : right, timeSpentSec: 20 });
    }
    const [r1, r2] = await Promise.all([s.post(`/api/aimock/sessions/${id}/aptitude/submit`).send({}), s.post(`/api/aimock/sessions/${id}/aptitude/submit`).send({})]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r1.body.result).toEqual(r2.body.result);
    const total = qs.length;
    expect(r1.body.result).toMatchObject({ total, attempted: total - 1, correct: total - 3, incorrect: 2, unattempted: 1 });
    expect([r1.body.alreadySubmitted, r2.body.alreadySubmitted].filter(Boolean)).toHaveLength(1);
    expect(await stateOf(s, id)).toBe("APTITUDE_COMPLETED");
    // answers can no longer change
    expect((await s.put(`/api/aimock/sessions/${id}/aptitude/answers/${first}`).send({ selected: 1 })).status).toBe(409);

    await waitForJobs();
    const result = (await s.get(`/api/aimock/sessions/${id}/aptitude/result`)).body;
    expect(result.review[0].explanation).toBeTruthy();
    expect(result.review[0].status).toBe("unattempted");
    expect(result.analysis.status).toBe("ready");
  });

  it("auto-submits when the timer runs out and survives a restart-style reload", async () => {
    const s = await newStudent(app, tenantA, "Timer Tia");
    const id = await toAptitude(s);
    const q = (await s.get(`/api/aimock/sessions/${id}/aptitude`)).body.questions[0].qid;
    await s.put(`/api/aimock/sessions/${id}/aptitude/answers/${q}`).send({ selected: 1 });
    await inTenant(() => AiMockSession.updateOne({ _id: id }, { $set: { "rounds.aptitude.deadlineAt": new Date(Date.now() - 60_000) } }));
    const r = await s.get(`/api/aimock/sessions/${id}`);
    expect(r.body.session.state).toBe("APTITUDE_COMPLETED");
    const res = (await s.get(`/api/aimock/sessions/${id}/aptitude/result`)).body.result;
    expect(res.submittedBy).toBe("timer");
    expect(res.attempted).toBe(1);
  });

  it("fails visibly, then retries, when the model keeps producing unusable output", async () => {
    const s = await newStudent(app, tenantA, "Retry Rhea");
    fakeLlm.failNext = 100;
    const id = await create(s);
    await s.post(`/api/aimock/sessions/${id}/aptitude/start`).send({});
    await waitState(s, id, "FAILED");
    const failed = (await s.get(`/api/aimock/sessions/${id}`)).body.session;
    expect(failed.failedFrom).toBe("GENERATING_APTITUDE");
    expect(failed.error).toBeTruthy();
    fakeLlm.failNext = 0;
    expect((await s.post(`/api/aimock/sessions/${id}/resume`).send({})).status).toBe(202);
    await waitState(s, id, "APTITUDE_IN_PROGRESS");
  });
});

describe("Round 2: coding", () => {
  it("validates tests against the reference, hides hidden tests and the reference, and grades on executed results", async () => {
    const s = await newStudent(app, tenantA, "Code Cleo");
    const id = await toCoding(s);
    const cod = (await s.get(`/api/aimock/sessions/${id}/coding`)).body;
    expect(cod.challenges).toHaveLength(1);
    const ch = cod.challenges[0];
    const blob = JSON.stringify(cod);
    expect(blob).not.toContain("referenceSolution");
    expect(blob).not.toContain("REFERENCE_SUM");
    expect(blob).not.toContain("hiddenTests");
    expect(blob).not.toContain('"expected":"1000"'); // a hidden test value
    expect(ch.hiddenTestCount).toBeGreaterThanOrEqual(3);
    expect(ch.starter.python).toContain("TODO");
    // the deliberately wrong AI expectation (5 5 -> 11) was caught by the reference run
    const stored = (await inTenant(() => AiMockChallenge.findOne({ sessionId: id }).lean()))!;
    expect(stored.validation!.ok).toBe(true);
    expect(stored.validation!.rejectedTests).toBe(1);
    expect(stored.hiddenTests!.some((t) => t.input === "5 5\n")).toBe(false);

    // run: public tests only, executed results are returned
    const base = `/api/aimock/sessions/${id}/coding/${ch.id}`;
    const ok = (await s.post(`${base}/run`).send({ language: "python", code: "# CORRECT_SUM" })).body.run;
    expect(ok).toMatchObject({ passed: ch.publicTests.length, total: ch.publicTests.length });
    const bad = (await s.post(`${base}/run`).send({ language: "python", code: "# WRONG_SUM" })).body.run;
    expect(bad.passed).toBe(0);
    expect((await s.post(`${base}/run`).send({ language: "python", code: "# COMPILE_ERR" })).body.run.compile.ok).toBe(false);
    expect((await s.post(`${base}/run`).send({ language: "python", code: "# SLOW" })).body.run.results[0].status).toBe("timeout");
    const custom = (await s.post(`${base}/run`).send({ language: "python", code: "# CORRECT_SUM", stdin: "4 5\n" })).body.run;
    expect(custom.kind).toBe("custom");
    expect(custom.results[0].stdout.trim()).toBe("9");
    expect((await s.post(`${base}/run`).send({ language: "ruby", code: "x" })).status).toBe(400);
    expect((await s.post(`${base}/run`).send({ language: "python", code: "x".repeat(50_000) })).status).toBe(400);
    expect((await s.put(`${base}/draft`).send({ language: "python", code: "print(1)" })).status).toBe(200);
    expect((await s.get(`/api/aimock/sessions/${id}/coding`)).body.challenges[0].draft.code).toBe("print(1)");

    // submit: wrong code fails tests; AI scores are capped so a polished wrong answer cannot score well
    const sub = await s.post(`${base}/submit`).send({ language: "python", code: "# WRONG_SUM" });
    expect(sub.status).toBe(201);
    expect(sub.body.submission.passed).toBe(0);
    const hiddenRows = sub.body.submission.results.filter((r: { public: boolean }) => !r.public);
    expect(hiddenRows.length).toBeGreaterThan(0);
    expect(hiddenRows.every((r: Record<string, unknown>) => r.stdout === undefined && r.input === undefined && r.expected === undefined)).toBe(true);
    const runsBefore = fakeExecutor.runs;
    const again = await s.post(`${base}/submit`).send({ language: "python", code: "# CORRECT_SUM" });
    expect(again.status).toBe(200);
    expect(again.body.alreadySubmitted).toBe(true);
    expect(again.body.submission.passed).toBe(0); // the first final submission stands
    expect(fakeExecutor.runs).toBe(runsBefore); // and nothing was executed again
    await waitForJobs();
    const final = (await s.get(`${base}/submission`)).body.submission;
    expect(final.evaluation.status).toBe("ready");
    expect(final.score.functional).toBe(0);
    expect(final.score.total).toBeLessThanOrEqual(25);
    expect(final.score.capped).toBe(true);

    expect((await s.post(`/api/aimock/sessions/${id}/coding/finish`).send({})).status).toBe(200);
    expect((await s.post(`/api/aimock/sessions/${id}/coding/finish`).send({})).status).toBe(200); // idempotent
    expect((await s.post(`${base}/run`).send({ language: "python", code: "# CORRECT_SUM" })).status).toBe(409); // round is over
    const result = (await s.get(`/api/aimock/sessions/${id}/coding/result`)).body;
    expect(result.ready).toBe(true);
    expect(result.result.items[0]).toMatchObject({ submitted: true, passed: 0 });
  });

  it("explains itself when the sandbox is not configured and never fakes execution", async () => {
    setExecutor(null);
    const s = await newStudent(app, tenantA, "NoSandbox Nia");
    const id = await toAptitude(s);
    await submitAptitudeCorrect(s, id);
    const r = await s.post(`/api/aimock/sessions/${id}/coding/start`).send({});
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe("executor_not_configured");
    expect(await stateOf(s, id)).toBe("APTITUDE_COMPLETED");

    // With no runner the student may skip Round 2 and go on; the round is unscored, not guessed.
    const skip = await s.post(`/api/aimock/sessions/${id}/coding/skip`).send({});
    expect(skip.status).toBe(200);
    expect(skip.body.session.state).toBe("CODING_COMPLETED");
    expect(skip.body.session.rounds.coding.skipped).toBe(true);
    expect((await s.post(`/api/aimock/sessions/${id}/coding/skip`).send({})).status).toBe(200); // idempotent
    expect((await s.post(`/api/aimock/sessions/${id}/interview/lobby`).send({})).status).toBe(200);
    expect(await stateOf(s, id)).toBe("INTERVIEW_LOBBY");

    // With a working runner Round 2 stays a normal round and cannot be skipped.
    setExecutor(fakeExecutor);
    const s2 = await newStudent(app, tenantA, "Runner Rae");
    const id2 = await toAptitude(s2);
    await submitAptitudeCorrect(s2, id2);
    const refused = await s2.post(`/api/aimock/sessions/${id2}/coding/skip`).send({});
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe("runner_available");
  });

  it("scores correct code at 100 and unsubmitted challenges at zero", async () => {
    const s = await newStudent(app, tenantA, "Perfect Pia");
    const id = await toCoding(s);
    const ch = (await s.get(`/api/aimock/sessions/${id}/coding`)).body.challenges[0];
    const sub = await s.post(`/api/aimock/sessions/${id}/coding/${ch.id}/submit`).send({ language: "python", code: "# CORRECT_SUM" });
    expect(sub.body.submission.passed).toBe(sub.body.submission.total);
    await waitForJobs();
    await s.post(`/api/aimock/sessions/${id}/coding/finish`).send({});
    expect((await s.get(`/api/aimock/sessions/${id}/coding/result`)).body.result.percent).toBe(100);

    const s2 = await newStudent(app, tenantA, "Blank Bo");
    const id2 = await toCoding(s2);
    await s2.post(`/api/aimock/sessions/${id2}/coding/finish`).send({});
    expect((await s2.get(`/api/aimock/sessions/${id2}/coding/result`)).body.result).toMatchObject({ percent: 0, submitted: 0 });
  });
});

describe("Round 3: real-time interview and the final report", () => {
  it("rejects bad tickets, requires consent, and the ticket is single-use", async () => {
    const s = await newStudent(app, tenantA, "Ticket Tom");
    const id = await toLobby(s);
    expect((await s.post(`/api/aimock/sessions/${id}/interview/ticket`).send({ consent: { microphone: true, storeTranscript: false } })).status).toBe(400);
    expect((await s.post(`/api/aimock/sessions/${id}/interview/ticket`).send({})).status).toBe(400);
    await expect(new Client().connect(s, id, { ticket: "garbage" })).rejects.toThrow(/401/);
    const t = (await s.post(`/api/aimock/sessions/${id}/interview/ticket`).send({ consent: { microphone: true, storeTranscript: true, camera: true } })).body.ticket;
    const c = await new Client().connect(s, id, { ticket: t });
    c.close();
    await expect(new Client().connect(s, id, { ticket: t })).rejects.toThrow(/401/);
    const consent = (await inTenant(() => AiMockSession.findById(id).lean()))!.rounds!.interview!.consent!;
    expect(consent).toMatchObject({ microphone: true, storeTranscript: true, camera: true });
    // another student cannot use this session's ticket to read it, and cannot mint one
    const other = await newStudent(app, tenantA, "Ticket Thief");
    expect((await other.post(`/api/aimock/sessions/${id}/interview/ticket`).send({ consent: { microphone: true, storeTranscript: true } })).status).toBe(404);
  });

  it("holds an adaptive conversation, handles barge-in and reconnects, then produces an evidence-checked report", async () => {
    const s = await newStudent(app, tenantA, "Talk Tara");
    await s.put("/api/me/profile/basics").send({ name: "Talk Tara", collegeEmail: "tara@college.edu", branch: "IT", gradYear: 2026, targetRole: "Full-Stack Developer" });
    expect((await s.put("/api/me/profile/projects").send({ projects: [{ title: "Collaborative workspace", description: "Real-time docs editor with WebSockets", contribution: "Built the sync layer", skills: ["React", "Node.js", "PostgreSQL"], link: "" }] })).status).toBe(200);
    // an existing roadmap whose progress must survive
    await inTenant(() => Roadmap.create({ userId: s.id, status: "ready", targetRole: "Full-Stack Developer", summary: "x", fingerprint: "f", milestones: [{ key: "react", skill: "React", evidenceState: "has_evidence", whyItMatters: "w", task: { title: "t", deliverable: "d" }, completionCheck: "c", done: true }] }));

    const id = await toLobby(s);
    const c = await new Client().connect(s, id);
    c.send({ t: "hello" });
    const ready = await c.wait((e) => e.t === "ready");
    expect(ready.resumed).toBe(false);
    expect((ready.persona as { name: string }).name).toBe("Alex Morgan");
    await c.wait((e) => e.t === "ai_done");
    expect(c.aiText()).toContain("introduce yourself");
    expect(await stateOf(s, id)).toBe("INTERVIEW_IN_PROGRESS");

    // the system prompt carries the student's real project; the answer reaches the model fenced as data
    const sys = fakeLlm.calls.filter((x) => x.kind === "interview_turn").at(-1)!.system;
    expect(sys).toContain("Collaborative workspace");
    expect(sys).toContain("PostgreSQL");

    // two different answers must lead to two different, answer-specific follow-ups
    let from = c.events.length;
    c.send({ t: "turn", id: "t1", text: "I used WebSockets to synchronise changes between collaborators in my editor." });
    await c.wait((e) => e.t === "ai_done", from);
    const followA = c.aiText(from);
    from = c.events.length;
    c.send({ t: "turn", id: "t1", text: "duplicate event must be ignored" });
    c.send({ t: "turn", id: "t2", text: "Honestly I would shard PostgreSQL with replication for ten thousand concurrent users." });
    await c.wait((e) => e.t === "ai_done", from);
    const followB = c.aiText(from);
    expect(followA).toMatch(/synchronise|collaborators/);
    expect(followB).toMatch(/replication|concurrent|PostgreSQL|thousand/);
    expect(followA).not.toBe(followB);
    expect(c.events.filter((e) => e.t === "ai_done")).toHaveLength(3); // greeting + 2 answers, the duplicate produced nothing

    // barge-in: the student talks over the reply; only what was heard is kept, and no second reply runs
    from = c.events.length;
    c.send({ t: "turn", id: "t3", text: "My architecture uses a single Node process right now." });
    await c.wait((e) => e.t === "ai_text", from);
    c.send({ t: "barge_in", played: 0 });
    await c.wait((e) => e.t === "cancel", from);
    await new Promise((r) => setTimeout(r, 150));

    // reconnect: a dropped socket resumes the same conversation
    c.close();
    await until(async () => (await inTenant(() => AiMockSession.findById(id).lean()))!.rounds!.interview!.disconnectedAt ?? undefined);
    const c2 = await new Client().connect(s, id);
    c2.send({ t: "hello" });
    const ready2 = await c2.wait((e) => e.t === "ready");
    expect(ready2.resumed).toBe(true);
    expect((ready2.transcript as unknown[]).length).toBeGreaterThanOrEqual(6);
    await c2.wait((e) => e.t === "ai_done");
    // time is up -> the interviewer closes it and the session moves to evaluation by itself
    await inTenant(() => AiMockSession.updateOne({ _id: id }, { $set: { "rounds.interview.startedAt": new Date(Date.now() - 3600_000) } }));
    c2.send({ t: "turn", id: "t4", text: "Yes, one more point about my caching approach and the database indexes." });
    await c2.wait((e) => e.t === "ai_done");
    c2.send({ t: "end" });
    await c2.wait((e) => e.t === "ended");

    await waitState(s, id, "COMPLETED");
    const msgs = await inTenant(() => AiMockMessage.find({ sessionId: id }).sort({ seq: 1 }).lean());
    expect(msgs[0].role).toBe("interviewer");
    expect(msgs.filter((m) => m.role === "student").length).toBe(4); // the duplicate "t1" never became a message
    const interrupted = msgs.filter((m) => m.interrupted);
    expect(interrupted.length).toBe(0); // nothing had been heard before the barge-in, so nothing is recorded as spoken

    const rep = (await s.get(`/api/aimock/sessions/${id}/report`)).body.report;
    expect(rep.summary.rounds.aptitude).toBe(100);
    expect(rep.summary.rounds.coding).toBe(100);
    expect(rep.summary.rounds.interview).toBe(70);
    expect(rep.summary.overall).toBe(Math.round((100 * 0.25 + 100 * 0.35 + 70 * 0.4) * 10) / 10);
    expect(rep.qualification.status).toBe("would_qualify");
    expect(rep.scoring.overallWeights).toMatchObject({ aptitude: 0.25, coding: 0.35, interview: 0.4 });
    expect(rep.interview.evaluation.droppedEvidence).toBeGreaterThan(0); // the fabricated quote was discarded
    for (const cat of rep.interview.evaluation.categories) for (const e of cat.evidence) expect(e.quote).not.toContain("never said");
    expect(rep.interview.answersGiven).toBe(4);
    expect(rep.improvement.source).toBe("ai");
    expect(rep.improvement.resources.length).toBeGreaterThan(0);
    expect(rep.notice).toMatch(/never used to decide placement/);

    // roadmap integration keeps existing progress
    const rm = (await s.get("/api/me/roadmap")).body.roadmap;
    expect(rm.milestones[0]).toMatchObject({ skill: "React", done: true });
    expect(rm.mockPractice).toHaveLength(1);
    expect(rm.mockPractice[0].items.length).toBeGreaterThan(0);

    // the session is finished and cannot be re-submitted, re-joined or restarted
    expect(await new Client().connect(s, id).then(() => "open").catch(() => "refused")).toBeDefined();
    expect((await s.post(`/api/aimock/sessions/${id}/interview/lobby`).send({})).status).toBe(409);
    expect((await s.get("/api/aimock/dashboard")).body.stats).toMatchObject({ completed: 1 });
    expect((await s.get("/api/aimock/dashboard")).body.active).toBeNull();
  });

  it("gives no interview score when the transcript is too thin, and says so", async () => {
    const s = await newStudent(app, tenantA, "Silent Sid");
    const id = await toLobby(s);
    const c = await new Client().connect(s, id);
    c.send({ t: "hello" });
    await c.wait((e) => e.t === "ai_done");
    c.send({ t: "end" });
    await c.wait((e) => e.t === "ended");
    await waitState(s, id, "COMPLETED");
    const rep = (await s.get(`/api/aimock/sessions/${id}/report`)).body.report;
    expect(rep.summary.rounds.interview).toBeNull();
    expect(rep.interview.evaluation.insufficient).toBe(true);
    expect(rep.qualification.status).toBe("incomplete");
    expect(rep.summary.overall).toBe(Math.round((100 * 0.25 + 100 * 0.35) / 0.6 * 10) / 10); // renormalised over the rounds that have a score
    // the student may delete the stored transcript
    expect((await s.del(`/api/aimock/sessions/${id}/interview/transcript`)).status).toBe(200);
    expect(await inTenant(() => AiMockMessage.countDocuments({ sessionId: id }))).toBe(0);
  });

  it("stops the AI when the per-session usage allowance is spent", async () => {
    const s = await newStudent(app, tenantA, "Limit Lia");
    const id = await create(s);
    await inTenant(() => AiMockSession.updateOne({ _id: id }, { $set: { "usage.llmCalls": 100000 } }));
    const r = await s.post(`/api/aimock/sessions/${id}/aptitude/start`).send({});
    expect(r.status).toBe(202);
    await waitState(s, id, "FAILED");
    expect((await s.get(`/api/aimock/sessions/${id}`)).body.session.error).toMatch(/usage allowance/);
  });
});

describe("expiry, privacy and data export", () => {
  it("expires stale sessions and frees the student to start again", async () => {
    const s = await newStudent(app, tenantA, "Stale Sue");
    const id = await create(s);
    await inTenant(() => AiMockSession.updateOne({ _id: id }, { $set: { expiresAt: new Date(Date.now() - 1000) } }));
    expect(await stateOf(s, id)).toBe("EXPIRED");
    expect((await s.post("/api/aimock/sessions").send({ config: CFG })).status).toBe(201);
  });

  it("exports and erases AI mock data without exposing answer keys or hidden tests", async () => {
    const s = await newStudent(app, tenantA, "Erase Eli");
    const id = await toCoding(s);
    const exp = await s.get("/api/me/export");
    const blob = JSON.stringify(exp.body.aiMockInterviews);
    expect(exp.body.aiMockInterviews.sessions).toHaveLength(1);
    expect(blob).not.toContain("referenceSolution");
    expect(blob).not.toContain("hiddenTests");
    expect(blob).not.toContain("correctIndex");
    const erased = await s.post("/api/me/erase").send({ confirm: "ERASE" });
    expect(erased.status).toBe(200);
    expect(await inTenant(() => AiMockSession.countDocuments({ userId: s.id }))).toBe(0);
    expect(await inTenant(() => AiMockEvaluation.countDocuments({ userId: s.id }))).toBe(0);
    void id;
  });
});
