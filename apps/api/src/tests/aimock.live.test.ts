// LIVE verification against the real services. Skipped unless AIMOCK_LIVE=1 and PISTON_URL are set:
//   AIMOCK_LIVE=1 PISTON_URL=http://localhost:2000 npx vitest run src/tests/aimock.live.test.ts
// It uses the real NVIDIA model for generation, interviewing and evaluation, real Riva TTS, and a real Piston sandbox.
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { createApp } from "../app";
import { runWithTenant } from "../db/context";
import { AiMockChallenge, AiMockSession, Tenant } from "../db/models";
import { waitForJobs } from "../modules/aimock/session";
import { attachInterviewSocket } from "../modules/aimock/ws";
import { seedDatabase } from "../seed/seed";
import { newStudent } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

const live = Boolean(process.env.AIMOCK_LIVE && process.env.PISTON_URL);
const app = createApp();
let tenantA = "";
let server: http.Server;
let port = 0;
const log = (...a: unknown[]) => console.log("[LIVE]", ...a);

beforeAll(async () => {
  if (!live) return;
  await startTestDb();
  await seedDatabase({ reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
  server = http.createServer(app);
  attachInterviewSocket(server);
  await new Promise<void>((r) => server.listen(0, r));
  port = (server.address() as AddressInfo).port;
}, 600_000);
afterAll(async () => {
  if (!live) return;
  server.close();
  await stopTestDb();
});

async function until<T>(fn: () => Promise<T | false | undefined>, ms: number): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 500));
  }
}

describe.skipIf(!live)("live: real model, real sandbox, real speech", () => {
  it("runs the whole flow", async () => {
    const s = await newStudent(app, tenantA, "Live Lena");
    await s.put("/api/me/profile/basics").send({ name: "Live Lena", collegeEmail: "lena@college.edu", branch: "IT", gradYear: 2026, targetRole: "Full-Stack Developer" });
    await s.put("/api/me/profile/projects").send({
      projects: [{ title: "Collaborative workspace", description: "A real-time document editor where several users edit the same page. Uses WebSockets for sync and PostgreSQL for storage.", contribution: "I built the WebSocket sync layer and the Postgres schema", skills: ["React", "Node.js", "PostgreSQL"], link: "" }],
    });
    log("services", JSON.stringify((await s.get("/api/aimock/meta")).body.services));
    const created = await s.post("/api/aimock/sessions").send({ config: { role: "Full-Stack Developer", difficulty: "intermediate", persona: "senior-swe", language: "python", length: "short" } });
    const id = created.body.session.id as string;

    // Round 1
    let t0 = Date.now();
    await s.post(`/api/aimock/sessions/${id}/aptitude/start`).send({});
    await until(async () => {
      const st = (await s.get(`/api/aimock/sessions/${id}`)).body.session;
      if (st.state === "FAILED") throw new Error(`aptitude generation failed: ${st.error}`);
      return st.state === "APTITUDE_IN_PROGRESS";
    }, 300_000);
    const rec = await runWithTenant(tenantA, async () => (await AiMockSession.findById(id).lean())!.rounds!.aptitude!.generation);
    const apt = (await s.get(`/api/aimock/sessions/${id}/aptitude`)).body;
    log(`aptitude: ${apt.questions.length} questions in ${Date.now() - t0}ms; generation=${JSON.stringify(rec)}`);
    log("sample question:", JSON.stringify(apt.questions[0]));
    expect(apt.questions.length).toBeGreaterThanOrEqual(16);
    await s.post(`/api/aimock/sessions/${id}/aptitude/submit`).send({});

    // Round 2: the real sandbox runs the reference solution during generation; then real student runs
    t0 = Date.now();
    expect((await s.post(`/api/aimock/sessions/${id}/coding/start`).send({})).status).toBe(202);
    await until(async () => {
      const st = (await s.get(`/api/aimock/sessions/${id}`)).body.session;
      if (st.state === "FAILED") throw new Error(`coding generation failed: ${st.error}`);
      return st.state === "CODING_IN_PROGRESS";
    }, 400_000);
    const view = (await s.get(`/api/aimock/sessions/${id}/coding`)).body.challenges[0];
    const stored = await runWithTenant(tenantA, async () => (await AiMockChallenge.findOne({ sessionId: id }).lean())!);
    log(`coding challenge ready in ${Date.now() - t0}ms: "${view.title}" public=${view.publicTests.length} hidden=${stored.hiddenTests!.length} rejected=${stored.validation!.rejectedTests}`);
    const base = `/api/aimock/sessions/${id}/coding/${view.id}`;
    const wrong = (await s.post(`${base}/run`).send({ language: "python", code: "print('nope')" })).body.run;
    log("wrong code run:", JSON.stringify({ passed: wrong.passed, total: wrong.total }));
    expect(wrong.passed).toBeLessThan(wrong.total);
    expect((await s.post(`${base}/run`).send({ language: "python", code: "def f(:\n  pass" })).body.run.results[0].status).toBe("runtime_error");
    const loop = (await s.post(`${base}/run`).send({ language: "python", code: "while True: pass" })).body.run;
    log("infinite loop status:", loop.results[0].status);
    expect(loop.results[0].status).toBe("timeout");
    const net = (await s.post(`${base}/run`).send({ language: "python", code: "import urllib.request\nprint(urllib.request.urlopen('http://example.com',timeout=3).status)", stdin: "" })).body.run;
    log("network attempt:", JSON.stringify(net.results[0]).slice(0, 260));
    expect(String(net.results[0].stdout).trim()).not.toBe("200");
    const same = (await s.post(`${base}/run`).send({ language: "python", code: stored.referenceSolution! })).body.run;
    expect(same.passed).toBe(same.total);
    const sub = await s.post(`${base}/submit`).send({ language: "python", code: stored.referenceSolution! });
    log("reference as student submission:", sub.body.submission.passed, "/", sub.body.submission.total, "maxTimeMs", sub.body.submission.maxTimeMs, "maxMemoryKb", sub.body.submission.maxMemoryKb);
    expect(sub.body.submission.passed).toBe(sub.body.submission.total);
    await waitForJobs(90_000);
    log("AI code evaluation:", JSON.stringify((await s.get(`${base}/submission`)).body.submission.evaluation).slice(0, 400));
    await s.post(`/api/aimock/sessions/${id}/coding/finish`).send({});
    await s.post(`/api/aimock/sessions/${id}/interview/lobby`).send({});

    // Round 3: real LLM + real Riva TTS over a real WebSocket
    const ticket = (await s.post(`/api/aimock/sessions/${id}/interview/ticket`).send({ consent: { microphone: true, storeTranscript: true, camera: false } })).body.ticket;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/aimock/ws?ticket=${ticket}`, { headers: { origin: "http://localhost:3000" } });
    const events: Array<Record<string, unknown>> = [];
    let audioBytes = 0;
    ws.on("message", (d, bin) => (bin ? (audioBytes += (d as Buffer).length) : events.push(JSON.parse(String(d)))));
    await new Promise<void>((r) => ws.once("open", () => r()));
    const waitDone = async (from: number) => until(async () => events.slice(from).find((e) => e.t === "ai_done" || e.t === "error"), 60_000);
    const say = async (text: string) => {
      const from = events.length;
      const sentAt = Date.now();
      ws.send(JSON.stringify({ t: "turn", id: String(sentAt), text }));
      const done = await waitDone(from);
      const reply = events.slice(from).filter((e) => e.t === "ai_text").map((e) => e.text).join(" ");
      log(`STUDENT: ${text}`);
      log(`INTERVIEWER (${Date.now() - sentAt}ms; latency=${JSON.stringify((done as { latency?: unknown }).latency)}): ${reply}`);
      return reply as string;
    };
    ws.send(JSON.stringify({ t: "hello" }));
    await waitDone(0);
    log("INTERVIEWER greeting:", events.filter((e) => e.t === "ai_text").map((e) => e.text).join(" "), "| audio bytes so far", audioBytes);
    const a = await say("Hi, I'm Lena, an IT student. I mostly build full-stack apps with React and Node, and my main project is a collaborative workspace where people edit documents together.");
    const b = await say("We used WebSockets, and honestly for conflicts we just let the last write win. I know that loses edits if two people type in the same paragraph.");
    const c = await say("If we had ten thousand concurrent users I would put Redis pub/sub between several Node instances and move sessions out of memory.");
    expect(new Set([a, b, c]).size).toBe(3);
    log("TTS audio bytes received:", audioBytes, `(${(audioBytes / 2 / 22050).toFixed(1)}s of speech)`);
    expect(audioBytes).toBeGreaterThan(50_000);
    ws.send(JSON.stringify({ t: "end" }));
    await until(async () => {
      const st = (await s.get(`/api/aimock/sessions/${id}`)).body.session;
      if (st.state === "FAILED") throw new Error(`evaluation failed: ${st.error}`);
      return st.state === "COMPLETED";
    }, 300_000);
    const rep = (await s.get(`/api/aimock/sessions/${id}/report`)).body.report;
    log("REPORT summary:", JSON.stringify(rep.summary), "qualification:", rep.qualification.status);
    log("INTERVIEW eval:", JSON.stringify({ score: rep.interview.score, dropped: rep.interview.evaluation.droppedEvidence, reliability: rep.interview.evaluation.transcriptReliability, missed: rep.interview.evaluation.missedConcepts }));
    log("PLAN:", JSON.stringify(rep.improvement).slice(0, 600));
    log("LATENCY:", JSON.stringify(rep.interview.latency));
  }, 1_200_000);
});
