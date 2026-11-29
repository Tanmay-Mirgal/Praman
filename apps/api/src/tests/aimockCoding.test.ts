import { describe, expect, it } from "vitest";
import { AiMockChallenge, AiMockSession } from "../db/models";
import { waitForJobs } from "../modules/aimock/session";
import { challengePrompt, DSA_TOPICS, dsaTopicFor } from "../modules/aimock/coding";
import { resetSandboxCheck } from "../modules/aimock/executor";
import { fakeExecutor, fakeLlm } from "./aimockFakes";
import { useMockHarness, type Student } from "./aimockHarness";

const h = useMockHarness();
const coding = async (s: Student, id: string) => (await s.get(`/api/aimock/sessions/${id}/coding`)).body;
const gen = async (s: Student, id: string) => (await coding(s, id)).generation as { status: string; challengesDone: number; challengesTotal: number };
const generated = (s: Student, id: string) => h.until(async () => ((await gen(s, id)).status !== "generating" ? true : undefined), 20000);
async function startCoding(s: Student, over: Record<string, unknown> = {}) {
  const id = await h.toAptitudeCompleted(s, over);
  expect((await s.post(`/api/aimock/sessions/${id}/coding/start`).send({})).status).toBe(202);
  return id;
}

describe("Round 2: progressive generation", () => {
  it("opens the round after challenge 1 validates; challenge 2 arrives later", async () => {
    const s = await h.student("Prog Pat");
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    fakeLlm.beforeCoding = async ({ challenge }) => {
      if (challenge >= 2) await gate;
    };
    const id = await startCoding(s, { length: "standard" });
    await h.waitState(s, id, "CODING_IN_PROGRESS");
    const early = await coding(s, id);
    expect(early.challenges).toHaveLength(1);
    expect(early.generation).toMatchObject({ status: "generating", challengesDone: 1, challengesTotal: 2 });
    expect(early.deadlineAt).toBeTruthy();
    release();
    await generated(s, id);
    const done = await coding(s, id);
    expect(done.challenges.map((c: { order: number }) => c.order)).toEqual([1, 2]);
    expect(done.generation.status).toBe("ready");
  });

  it("hedged generation keeps the first valid challenge and aborts the slower attempt", async () => {
    const s = await h.student("Hedge Hal");
    let loserAborted = false;
    fakeLlm.beforeCoding = async ({ n, signal }) => {
      if (n !== 1) return; // the first call to arrive is slow; the second answers at once
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, 3000);
        signal?.addEventListener("abort", () => (clearTimeout(t), resolve()));
      });
      if (signal?.aborted) {
        loserAborted = true;
        throw new Error("aborted by hedge");
      }
    };
    const id = await startCoding(s);
    await h.waitState(s, id, "CODING_IN_PROGRESS");
    expect((await coding(s, id)).challenges).toHaveLength(1);
    await h.until(async () => (loserAborted ? true : undefined), 5000);
    await waitForJobs();
    expect(fakeLlm.codingCalls).toBeGreaterThanOrEqual(2);
  });

  it("a failed challenge 2 leaves the round usable as partial", async () => {
    const s = await h.student("Partial Pru");
    fakeLlm.beforeCoding = ({ challenge }) => {
      if (challenge >= 2) throw new Error("provider unavailable");
    };
    const id = await startCoding(s, { length: "standard" });
    await h.waitState(s, id, "CODING_IN_PROGRESS");
    await generated(s, id);
    expect(await gen(s, id)).toMatchObject({ status: "partial", challengesDone: 1 });
    expect((await h.sessionOf(s, id)).state).toBe("CODING_IN_PROGRESS");
  });

  it("restarts stranded challenge generation after a restart-style reload", async () => {
    const s = await h.student("Restart Rex");
    const id = await startCoding(s, { length: "standard" });
    await h.waitState(s, id, "CODING_IN_PROGRESS");
    await generated(s, id);
    await waitForJobs();
    await h.inTenant(async () => {
      await AiMockChallenge.deleteMany({ sessionId: id, order: { $gt: 1 } });
      await AiMockSession.updateOne({ _id: id }, { $set: { "rounds.coding.generation.status": "generating", "rounds.coding.generation.challengesDone": 1 } });
    });
    await s.get(`/api/aimock/sessions/${id}`); // touching the session applies the lifecycle rules
    await generated(s, id);
    expect((await coding(s, id)).challenges).toHaveLength(2);
  });
});

describe("Round 2: a runner that answers but cannot run code", () => {
  it("is refused at once with a clear message, before the student waits on a skeleton", async () => {
    const s = await h.student("Broken Bea");
    const id = await h.toAptitudeCompleted(s);
    fakeExecutor.broken = "Cannot run proxy, clone failed: Invalid argument";
    resetSandboxCheck();
    try {
      const r = await s.post(`/api/aimock/sessions/${id}/coding/start`).send({});
      expect(r.status).toBe(503);
      expect(r.body.error.code).toBe("executor_unavailable");
      expect(r.body.error.message).toContain("Code runner isn't working");
      expect((await h.sessionOf(s, id)).state).toBe("APTITUDE_COMPLETED");
      expect(fakeLlm.calls.filter((c) => c.kind === "coding_gen")).toHaveLength(0); // no model call was spent
    } finally {
      fakeExecutor.broken = null;
      resetSandboxCheck();
    }
    expect((await s.post(`/api/aimock/sessions/${id}/coding/start`).send({})).status).toBe(202); // and it starts once the runner works
  });
});

describe("Round 2: problems are plain data-structures-and-algorithms questions", () => {
  const ctx = { role: "Full-Stack Developer", skills: ["React", "Node.js"], projects: ["Campus event portal"] } as never;
  it("asks for a classic, simple DSA problem with no business scenario, whatever the role", () => {
    const roles = ["Full-Stack Developer", "Frontend Developer", "Backend Developer", "Data Analyst", "DevOps Engineer"];
    for (const role of roles) {
      const topic = dsaTopicFor(role, 0);
      expect(DSA_TOPICS).toContain(topic);
      const user = challengePrompt({ ...(ctx as object), role } as never, topic, "intermediate", [], "", 0).user;
      expect(user).toMatch(/data structures and algorithms/i);
      expect(user).toMatch(/no (business )?(story|scenario)/i);
      expect(user).toMatch(/LeetCode Easy/);
      expect(user).not.toMatch(/API request|database-query|Relevant to the student/i);
    }
  });
  it("gives each challenge of an attempt a different topic, and attempts do not all start the same", () => {
    expect(new Set([0, 1, 2].map((i) => dsaTopicFor("sess-a", i))).size).toBe(3);
    expect(new Set(["a1", "b2", "c3", "d4", "e5", "f6", "g7", "h8"].map((id) => dsaTopicFor(id, 0))).size).toBeGreaterThan(2);
  });
});

describe("Round 2: generation stranded by an API restart", () => {
  async function stranded(name: string, age: "fresh" | "old") {
    const s = await h.student(name);
    const id = await startCoding(s, { length: "short" });
    await h.waitState(s, id, "CODING_IN_PROGRESS");
    await generated(s, id);
    await waitForJobs();
    await h.inTenant(async () => {
      await AiMockChallenge.deleteMany({ sessionId: id });
      await AiMockSession.updateOne({ _id: id }, { $set: { state: "GENERATING_CODING_TEST" }, $unset: { "rounds.coding.generation": "" } });
      if (age === "old") await AiMockSession.updateOne({ _id: id }, { $set: { updatedAt: new Date(Date.now() - 3600_000) } }, { timestamps: false });
    });
    return { s, id };
  }
  it("is carried on after a restart instead of failing the student's attempt", async () => {
    const { s, id } = await stranded("Restart Ria", "fresh");
    await s.get(`/api/aimock/sessions/${id}`); // touching the session applies the lifecycle rules
    await h.waitState(s, id, "CODING_IN_PROGRESS");
    expect((await coding(s, id)).challenges).toHaveLength(1);
  });
  it("still fails an attempt that has been stranded for a long time", async () => {
    const { s, id } = await stranded("Stale Sam", "old");
    const sess = (await s.get(`/api/aimock/sessions/${id}`)).body.session;
    expect(sess).toMatchObject({ state: "FAILED", failedFrom: "GENERATING_CODING_TEST" });
    expect(sess.error).toContain("interrupted");
  });
});

describe("Round 2: retry after a crash", () => {
  it("a retry after a failure that left challenge 1 stored still opens the round", async () => {
    const s = await h.student("Retry Ren");
    const id = await startCoding(s, { length: "standard" });
    await h.waitState(s, id, "CODING_IN_PROGRESS");
    await generated(s, id);
    await waitForJobs();
    await h.inTenant(async () => {
      await AiMockChallenge.deleteMany({ sessionId: id, order: { $gt: 1 } });
      await AiMockSession.updateOne({ _id: id }, { $set: { state: "FAILED", failedFrom: "GENERATING_CODING_TEST" } });
    });
    expect((await s.post(`/api/aimock/sessions/${id}/resume`).send({})).status).toBe(202);
    await h.waitState(s, id, "CODING_IN_PROGRESS");
    await generated(s, id);
    expect((await coding(s, id)).challenges).toHaveLength(2);
  });
});

describe("Round 2: verdicts", () => {
  it("every run carries a LeetCode-style verdict, with expected and actual for public tests", async () => {
    const s = await h.student("Verdict Vic");
    const id = await startCoding(s);
    await h.waitState(s, id, "CODING_IN_PROGRESS");
    const ch = (await coding(s, id)).challenges[0];
    const run = async (code: string, stdin?: string) => (await s.post(`/api/aimock/sessions/${id}/coding/${ch.id}/run`).send({ language: "python", code, ...(stdin ? { stdin } : {}) })).body.run;
    expect((await run("# CORRECT_SUM")).verdict).toBe("Accepted");
    const wrong = await run("# WRONG_SUM");
    expect(wrong.verdict).toBe("Wrong Answer");
    expect(wrong.results[0]).toMatchObject({ expected: "3", actual: "4\n" });
    expect((await run("# COMPILE_ERR")).verdict).toBe("Compilation Error");
    expect((await run("# SLOW")).verdict).toBe("Time Limit Exceeded");
    expect((await run("# CRASH")).verdict).toBe("Runtime Error");
    expect((await run("# CORRECT_SUM", "4 5\n")).verdict).toBeNull(); // a custom input has no expected output to judge against
    expect((await run("# SLOW", "4 5\n")).verdict).toBe("Time Limit Exceeded");
  });

  it("submit returns a verdict and never leaks hidden inputs or expected outputs", async () => {
    const s = await h.student("Hidden Hana");
    const id = await startCoding(s);
    await h.waitState(s, id, "CODING_IN_PROGRESS");
    const ch = (await coding(s, id)).challenges[0];
    const sub = await s.post(`/api/aimock/sessions/${id}/coding/${ch.id}/submit`).send({ language: "python", code: "# WRONG_SUM" });
    expect(sub.body.submission.verdict).toBe("Wrong Answer");
    const text = JSON.stringify(sub.body);
    for (const hidden of ["999 1", "42 58", "100 250", '"expected":"1000"']) expect(text).not.toContain(hidden);
    await waitForJobs();
  });
});
