import { describe, expect, it } from "vitest";
import { AiMockSession } from "../db/models";
import { waitForJobs } from "../modules/aimock/session";
import { fakeLlm } from "./aimockFakes";
import { useMockHarness } from "./aimockHarness";

const h = useMockHarness();
const ANSWER = "I used WebSockets to synchronise changes between collaborators in my editor and handled conflicts with a simple last writer wins rule.";

/** Runs a whole attempt with a real conversation (3 typed answers) through to a finished report. */
async function finishedReport(name: string) {
  const s = await h.student(name);
  const id = await h.toLobby(s);
  const c = await h.connect(s, id);
  c.send({ t: "hello" });
  await c.wait((e) => e.t === "ai_done");
  for (let i = 0; i < 3; i++) {
    const from = c.events.length;
    c.send({ t: "chat", id: `a${i}`, text: `${ANSWER} (${i})` });
    await c.wait((e) => e.t === "ai_done", from);
  }
  c.send({ t: "end" });
  await c.wait((e) => e.t === "ended");
  await h.waitState(s, id, "COMPLETED");
  await waitForJobs();
  return { s, id, report: (await s.get(`/api/aimock/sessions/${id}/report`)).body.report };
}

describe("the final report", () => {
  it("has the four rubric rows built from measured scores, per-question good and missing, and a next-practice list", async () => {
    const { report } = await finishedReport("Report Rita");
    expect(report.rubric.map((r: { key: string }) => r.key)).toEqual(["technicalDepth", "problemSolving", "communication", "roleReadiness"]);
    const byKey = Object.fromEntries(report.rubric.map((r: { key: string; score: number | null; summary: string }) => [r.key, r]));
    expect(byKey.technicalDepth.score).toBe(70); // every fake category scored 7/10
    expect(byKey.technicalDepth.summary).toBe("Solid fundamentals."); // the assessor's own words win over a band label
    expect(byKey.communication.summary).toBe("Clear and structured.");
    expect(byKey.roleReadiness.score).toBe(report.summary.readiness);
    const q = report.interview.evaluation.questions[0];
    expect(q.good).toBe("Clear and friendly opening.");
    expect(q.missing).toMatch(/concrete project/);
    expect(report.nextPractice).toEqual(expect.arrayContaining(["Operational transforms", "caching"]));
    expect(new Set(report.nextPractice.map((t: string) => t.toLowerCase())).size).toBe(report.nextPractice.length);
    expect(report.nextPractice.length).toBeLessThanOrEqual(8);
    expect(report.recording).toEqual({ available: false });
  });

  it("asks NVIDIA for structured output when it evaluates the interview", async () => {
    await finishedReport("Schema Sol");
    expect(fakeLlm.calls.find((c) => c.kind === "interview_eval")?.schema).toBe("interview_evaluation");
  });

  it("leaves rubric scores empty, not invented, when the transcript was too thin to score", async () => {
    const s = await h.student("Thin Theo");
    const id = await h.toLobby(s);
    const c = await h.connect(s, id);
    c.send({ t: "hello" });
    await c.wait((e) => e.t === "ai_done");
    c.send({ t: "end" });
    await c.wait((e) => e.t === "ended");
    await h.waitState(s, id, "COMPLETED");
    const rep = (await s.get(`/api/aimock/sessions/${id}/report`)).body.report;
    expect(rep.rubric.slice(0, 3).every((r: { score: number | null }) => r.score === null)).toBe(true);
    expect(rep.nextPractice).toEqual(expect.any(Array));
  });

  it("an older stored report without rubric or recording still renders", async () => {
    const { s, id } = await finishedReport("Old Ola");
    await h.inTenant(async () => {
      const { AiMockReport } = await import("../db/models");
      await AiMockReport.updateOne({ sessionId: id }, { $unset: { "data.rubric": 1, "data.nextPractice": 1, "data.recording": 1 } });
    });
    const res = await s.get(`/api/aimock/sessions/${id}/report`);
    expect(res.status).toBe(200);
    expect(res.body.report.recording).toEqual({ available: false });
    void AiMockSession;
  });
});
