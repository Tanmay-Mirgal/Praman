import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { runWithTenant } from "../db/context";
import { AiMockQuestion, AiMockSession, Tenant } from "../db/models";
import { batchRetry, planAptitudeBatches, PLAN } from "../modules/aimock/aptitudeBatches";
import { setExecutor } from "../modules/aimock/executor";
import { setLlmDriver } from "../modules/aimock/llm";
import { resetRateLimits } from "../modules/aimock/router";
import { waitForJobs } from "../modules/aimock/session";
import { seedDatabase } from "../seed/seed";
import { fakeExecutor, fakeLlm } from "./aimockFakes";
import { newStudent } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
let tenantA: string;
type Student = Awaited<ReturnType<typeof newStudent>>;
const CFG = { role: "Full-Stack Developer", difficulty: "intermediate", persona: "senior-swe", language: "python", length: "short" } as const;

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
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

const inTenant = <T>(fn: () => PromiseLike<T>) => runWithTenant(tenantA, async () => await fn());
async function until<T>(fn: () => Promise<T | false | undefined>, ms = 15000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - start > ms) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 30));
  }
}
const view = async (s: Student, id: string) => (await s.get(`/api/aimock/sessions/${id}/aptitude`)).body;
async function begin(s: Student) {
  const r = await s.post("/api/aimock/sessions").send({ config: CFG });
  const id = r.body.session.id as string;
  expect((await s.post(`/api/aimock/sessions/${id}/aptitude/start`).send({})).status).toBe(202);
  return id;
}
const inProgress = (s: Student, id: string) => until(async () => ((await s.get(`/api/aimock/sessions/${id}`)).body.session.state === "APTITUDE_IN_PROGRESS" ? true : undefined), 20000);
const generation = (s: Student, id: string) => view(s, id).then((v) => v.generation as { status: string; batchesDone: number; batchesTotal: number; target: number; loaded: number; failedBatches?: number[] });
const finished = (s: Student, id: string) => until(async () => ((await generation(s, id)).status !== "generating" ? true : undefined), 20000);

describe("planAptitudeBatches", () => {
  it("splits 20 questions into 4 batches of 5 and 30 into 6", () => {
    expect(planAptitudeBatches(20).map((b) => b.reduce((a, x) => a + x.n, 0))).toEqual([5, 5, 5, 5]);
    expect(planAptitudeBatches(30)).toHaveLength(6);
  });
  it("keeps every category within one question of its plan share", () => {
    const totals = new Map<string, number>();
    for (const b of planAptitudeBatches(20)) for (const x of b) totals.set(x.category, (totals.get(x.category) ?? 0) + x.n);
    for (const p of PLAN) expect(Math.abs((totals.get(p.category) ?? 0) - p.share * 20)).toBeLessThan(1);
  });
  it("puts a short last batch at the end when the target is not a multiple of 5", () => {
    expect(planAptitudeBatches(12).map((b) => b.reduce((a, x) => a + x.n, 0))).toEqual([5, 5, 2]);
  });
});

describe("Round 1: batched generation", () => {
  it("opens the round after the first batch while later batches are still pending, then fills in order", async () => {
    const s = await newStudent(app, tenantA, "Batch Bea");
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    fakeLlm.beforeAptitude = async ({ batch }) => {
      if (batch >= 2) await gate;
    };
    const id = await begin(s);
    await inProgress(s, id);
    const v = await view(s, id);
    expect(v.questions).toHaveLength(5);
    expect(v.generation).toMatchObject({ status: "generating", batchesDone: 1, batchesTotal: 4, target: 20, loaded: 5 });
    expect(v.deadlineAt).toBeTruthy();
    release();
    await finished(s, id);
    expect(await generation(s, id)).toMatchObject({ status: "ready", loaded: 20 });
    const stored = await inTenant(() => AiMockQuestion.find({ sessionId: id }).sort({ order: 1 }).lean());
    expect(stored.map((q) => q.order)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(new Set(stored.map((q) => q.statement)).size).toBe(20);
  });

  it("retries only the failed batch, skips it, and tops the deck up at the end", async () => {
    const s = await newStudent(app, tenantA, "Topup Tess");
    fakeLlm.beforeAptitude = ({ batch }) => {
      if (batch === 3) throw new Error("provider unavailable");
    };
    const id = await begin(s);
    await inProgress(s, id);
    await finished(s, id);
    const per = (n: number) => fakeLlm.aptitudeBatches.filter((b) => b === n).length;
    expect(per(3)).toBeGreaterThanOrEqual(3); // the batch itself was retried
    expect(per(1)).toBe(1);
    expect(per(2)).toBe(1);
    expect(per(4)).toBe(1);
    const g = await generation(s, id);
    expect(g.failedBatches).toEqual([3]);
    expect(g.status).toBe("ready"); // the top-up batch made up the missing questions
    expect(g.loaded).toBe(20);
    expect((await s.get(`/api/aimock/sessions/${id}`)).body.session.state).toBe("APTITUDE_IN_PROGRESS");
  });

  it("finishes partial, not failed, when later batches and the top-up all fail", async () => {
    const s = await newStudent(app, tenantA, "Partial Pia");
    fakeLlm.beforeAptitude = ({ batch }) => {
      if (batch >= 3) throw new Error("provider unavailable");
    };
    const id = await begin(s);
    await inProgress(s, id);
    await finished(s, id);
    const g = await generation(s, id);
    expect(g.status).toBe("partial");
    expect(g.loaded).toBe(10);
    expect((await s.get(`/api/aimock/sessions/${id}`)).body.session.state).toBe("APTITUDE_IN_PROGRESS");
  });

  it("fails the session when the first batch cannot be produced, and retry works", async () => {
    const s = await newStudent(app, tenantA, "First Fay");
    fakeLlm.beforeAptitude = () => {
      throw new Error("provider unavailable");
    };
    const id = await begin(s);
    const state = await until(async () => {
      const x = (await s.get(`/api/aimock/sessions/${id}`)).body.session;
      return x.state === "FAILED" ? x : undefined;
    }, 20000);
    expect(state.failedFrom).toBe("GENERATING_APTITUDE");
    fakeLlm.beforeAptitude = null;
    expect((await s.post(`/api/aimock/sessions/${id}/resume`).send({})).status).toBe(202);
    await inProgress(s, id);
  });

  it("stops appending once the student has submitted", async () => {
    const s = await newStudent(app, tenantA, "Submit Sam");
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    fakeLlm.beforeAptitude = async ({ batch }) => {
      if (batch >= 2) await gate;
    };
    const id = await begin(s);
    await inProgress(s, id);
    const sub = await s.post(`/api/aimock/sessions/${id}/aptitude/submit`).send({});
    expect(sub.status).toBe(200);
    expect(sub.body.result.total).toBe(5);
    // After submitting, the deck endpoint has no deck: the web app must cope with a response that carries no `generation`.
    const after = await s.get(`/api/aimock/sessions/${id}/aptitude`);
    expect(after.status).toBe(200);
    expect(after.body).toMatchObject({ submitted: true });
    expect(after.body.generation).toBeUndefined();
    release();
    await waitForJobs();
    expect(await inTenant(() => AiMockQuestion.countDocuments({ sessionId: id }))).toBe(5);
    const result = (await s.get(`/api/aimock/sessions/${id}/aptitude/result`)).body;
    expect(result.review).toHaveLength(5);
  });

  it("an older session without generation status renders as ready", async () => {
    const s = await newStudent(app, tenantA, "Old Olga");
    const id = await begin(s);
    await inProgress(s, id);
    await finished(s, id);
    await inTenant(() => AiMockSession.updateOne({ _id: id }, { $set: { "rounds.aptitude.generation": { model: "x", calls: 3, rejected: 2 } } }));
    expect(await generation(s, id)).toMatchObject({ status: "ready", loaded: 20 });
  });

  it("carries on a first batch that a restart cut short, instead of failing the attempt", async () => {
    const s = await newStudent(app, tenantA, "Cut Cai");
    const id = await begin(s);
    await inProgress(s, id);
    await finished(s, id);
    await waitForJobs();
    await inTenant(async () => {
      await AiMockQuestion.deleteMany({ sessionId: id });
      await AiMockSession.updateOne({ _id: id }, { $set: { state: "GENERATING_APTITUDE" }, $unset: { "rounds.aptitude.generation": "" } });
    });
    await s.get(`/api/aimock/sessions/${id}`);
    await inProgress(s, id);
    expect((await view(s, id)).questions.length).toBeGreaterThanOrEqual(3);
  });

  it("restarts stranded batch generation after a restart-style reload", async () => {
    const s = await newStudent(app, tenantA, "Restart Rue");
    const id = await begin(s);
    await inProgress(s, id);
    await finished(s, id);
    await waitForJobs();
    await inTenant(async () => {
      await AiMockQuestion.deleteMany({ sessionId: id, order: { $gt: 5 } });
      await AiMockSession.updateOne({ _id: id }, { $set: { "rounds.aptitude.generation.status": "generating", "rounds.aptitude.generation.batchesDone": 1 } });
    });
    await s.get(`/api/aimock/sessions/${id}`); // touching the session applies the lifecycle rules
    await finished(s, id);
    expect(await generation(s, id)).toMatchObject({ status: "ready", loaded: 20 });
    expect(await inTenant(() => AiMockQuestion.countDocuments({ sessionId: id }))).toBe(20);
  });
});
