import { afterAll, beforeAll, beforeEach, expect } from "vitest";
import { createApp } from "../app";
import { runWithTenant } from "../db/context";
import { Tenant } from "../db/models";
import { batchRetry } from "../modules/aimock/aptitudeBatches";
import { setExecutor } from "../modules/aimock/executor";
import { setLlmDriver } from "../modules/aimock/llm";
import { resetRateLimits } from "../modules/aimock/router";
import { seedDatabase } from "../seed/seed";
import { fakeExecutor, fakeLlm } from "./aimockFakes";
import { newStudent } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

/** Shared setup for AI mock tests: in-memory DB, seeded colleges, fake model and fake sandbox, plus small flow helpers. */
export type Student = Awaited<ReturnType<typeof newStudent>>;
export const CFG = { role: "Full-Stack Developer", difficulty: "intermediate", persona: "senior-swe", language: "python", length: "short" } as const;

export function useMockHarness() {
  const app = createApp();
  const ctx = { tenantA: "" };
  beforeAll(async () => {
    await startTestDb();
    await seedDatabase({ reset: true });
    ctx.tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
  });
  afterAll(async () => {
    setLlmDriver(null);
    setExecutor(null);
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
  return { app, tenant: () => ctx.tenantA, inTenant, until, sessionOf, waitState, student, toAptitudeCompleted };
}
