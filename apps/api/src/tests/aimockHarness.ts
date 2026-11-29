import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect } from "vitest";
import WebSocket from "ws";
import { createApp } from "../app";
import { runWithTenant } from "../db/context";
import { Tenant } from "../db/models";
import { batchRetry } from "../modules/aimock/aptitudeBatches";
import { setExecutor } from "../modules/aimock/executor";
import { setLlmDriver } from "../modules/aimock/llm";
import { resetRateLimits } from "../modules/aimock/router";
import { attachInterviewSocket } from "../modules/aimock/ws";
import { seedDatabase } from "../seed/seed";
import { fakeExecutor, fakeLlm } from "./aimockFakes";
import { newStudent } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

/** Shared setup for AI mock tests: in-memory DB, seeded colleges, fake model and fake sandbox, plus small flow helpers. */
export type Student = Awaited<ReturnType<typeof newStudent>>;
export const CFG = { role: "Full-Stack Developer", difficulty: "intermediate", persona: "senior-swe", language: "python", length: "short" } as const;

export function useMockHarness() {
  const app = createApp();
  const ctx = { tenantA: "", tenantB: "", port: 0 };
  let server: http.Server;
  beforeAll(async () => {
    await startTestDb();
    await seedDatabase({ reset: true });
    ctx.tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
    ctx.tenantB = String((await Tenant.findOne({ name: "Demo College B" }))!._id);
    server = http.createServer(app);
    attachInterviewSocket(server);
    await new Promise<void>((r) => server.listen(0, r));
    ctx.port = (server.address() as AddressInfo).port;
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

  const inTenant = <T>(fn: () => PromiseLike<T>) => runWithTenant(ctx.tenantA, async () => await fn());
  async function until<T>(fn: () => Promise<T | false | undefined>, ms = 15000): Promise<T> {
    const start = Date.now();
    for (;;) {
      const v = await fn();
      if (v) return v;
      if (Date.now() - start > ms) throw new Error("timed out waiting");
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  const sessionOf = async (s: Student, id: string) => {
    const r = await s.get(`/api/aimock/sessions/${id}`);
    if (!r.body.session) throw new Error(`GET session ${r.status} ${JSON.stringify(r.body)}`);
    return r.body.session;
  };
  const waitState = (s: Student, id: string, state: string) => until(async () => ((await sessionOf(s, id)).state === state ? true : undefined), 20000);
  const student = (name: string) => newStudent(app, ctx.tenantA, name);
  const studentB = (name: string) => newStudent(app, ctx.tenantB, name);

  /** Creates a session, generates the whole aptitude deck and submits it, leaving the session at APTITUDE_COMPLETED. */
  async function toAptitudeCompleted(s: Student, over: Record<string, unknown> = {}) {
    const r = await s.post("/api/aimock/sessions").send({ config: { ...CFG, ...over } });
    expect(r.status).toBe(201);
    const id = r.body.session.id as string;
    expect((await s.post(`/api/aimock/sessions/${id}/aptitude/start`).send({})).status).toBe(202);
    await waitState(s, id, "APTITUDE_IN_PROGRESS");
    await until(async () => ((await s.get(`/api/aimock/sessions/${id}/aptitude`)).body.generation.status !== "generating" ? true : undefined), 20000);
    expect((await s.post(`/api/aimock/sessions/${id}/aptitude/submit`).send({})).status).toBe(200);
    return id;
  }
  /** Walks a session through coding (every challenge submitted with correct code) to the interview lobby. */
  async function toLobby(s: Student, over: Record<string, unknown> = {}) {
    const id = await toAptitudeCompleted(s, over);
    expect((await s.post(`/api/aimock/sessions/${id}/coding/start`).send({})).status).toBe(202);
    await waitState(s, id, "CODING_IN_PROGRESS");
    await until(async () => ((await s.get(`/api/aimock/sessions/${id}/coding`)).body.generation.status !== "generating" ? true : undefined), 20000);
    for (const c of (await s.get(`/api/aimock/sessions/${id}/coding`)).body.challenges as Array<{ id: string }>) await s.post(`/api/aimock/sessions/${id}/coding/${c.id}/submit`).send({ language: "python", code: "# CORRECT_SUM\nprint(1)" });
    expect((await s.post(`/api/aimock/sessions/${id}/coding/finish`).send({})).status).toBe(200);
    expect((await s.post(`/api/aimock/sessions/${id}/interview/lobby`).send({})).status).toBe(200);
    return id;
  }
  const connect = (s: Student, id: string, consent: Record<string, unknown> = {}) => new Client(ctx.port, until).connect(s, id, consent);
  return { app, tenant: () => ctx.tenantA, inTenant, until, sessionOf, waitState, student, toAptitudeCompleted, toLobby, connect, studentB };
}

/** A WebSocket interview client that records every event, for driving the room the way the browser does. */
export class Client {
  ws!: WebSocket;
  events: Array<Record<string, unknown>> = [];
  binary = 0;
  constructor(
    private port: number,
    private until: <T>(fn: () => Promise<T | false | undefined>, ms?: number) => Promise<T>,
  ) {}
  async connect(s: Student, id: string, consent: Record<string, unknown> = {}) {
    const t = (await s.post(`/api/aimock/sessions/${id}/interview/ticket`).send({ consent: { microphone: true, storeTranscript: true, camera: false, ...consent } })).body.ticket as string;
    this.ws = new WebSocket(`ws://127.0.0.1:${this.port}/api/aimock/ws?ticket=${encodeURIComponent(t)}`, { headers: { origin: "http://localhost:3000" } });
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
  wait(pred: (e: Record<string, unknown>) => boolean, from = 0, ms = 10000) {
    return this.until(async () => this.events.slice(from).find(pred), ms);
  }
  aiText(from = 0) {
    return this.events.slice(from).filter((e) => e.t === "ai_text").map((e) => String(e.text)).join(" ");
  }
  close() {
    this.ws.close();
  }
}
