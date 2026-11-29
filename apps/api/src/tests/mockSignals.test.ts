import { describe, expect, it } from "vitest";
import { Application, AiMockEvaluation, AiMockMessage, AiMockSession, Drive } from "../db/models";
import { evaluateInterview } from "../modules/aimock/evaluation";
import { setLlmDriver } from "../modules/aimock/llm";
import { loginAgent } from "./helpers";
import { useMockHarness } from "./aimockHarness";

const h = useMockHarness();
const CFG = { role: "Backend Developer", difficulty: "intermediate", persona: "senior-swe", language: "python", length: "short" } as const;
const SAID = [
  "In my capstone I used Redis to cache the session lookups and it cut the page load a lot.",
  "We invalidated the Redis keys whenever a profile changed, because stale data caused a real bug.",
  "I would also add a queue so that slow jobs do not block the request, and I would measure it first.",
];

async function learner(name: string, skills = ["Redis", "SQL"]) {
  const s = await h.student(name);
  await s.put("/api/me/profile/basics").send({ name, collegeEmail: `${name.toLowerCase().replace(/[^a-z]/g, "")}@college.edu`, branch: "CSE", gradYear: 2026, targetRole: "Backend Developer" });
  await s.put("/api/me/profile/skills").send({ skills: skills.map((n) => ({ name: n })) });
  return s;
}
/** A session with a stored conversation, evaluated by a model that returns `quotes` for its technical scores. */
async function interview(s: Awaited<ReturnType<typeof learner>>, quotes: string[], score = 8) {
  const id = (await s.post("/api/aimock/sessions").send({ config: CFG })).body.session.id as string;
  await h.inTenant(async () => {
    let seq = 0;
    for (const text of SAID) {
      await AiMockMessage.create({ sessionId: id, userId: s.id, seq: ++seq, role: "interviewer", text: "Tell me more." });
      await AiMockMessage.create({ sessionId: id, userId: s.id, seq: ++seq, role: "student", text });
    }
  });
  const evalBody = {
    categories: [{ category: "technicalKnowledge", score, insufficientEvidence: false, summary: "ok", evidence: quotes.map((quote) => ({ quote, note: "n" })) }],
    questions: [], strongAnswers: [], weakAnswers: [], missedConcepts: [], technicalFeedback: "ok", communicationFeedback: "ok", recommendations: [], transcriptReliability: "good",
  };
  setLlmDriver({ complete: async () => JSON.stringify(evalBody), async *stream() { yield ""; } });
  await h.inTenant(async () => evaluateInterview((await AiMockSession.findById(id))! as never));
  return id;
}
const skill = async (s: Awaited<ReturnType<typeof learner>>, name: string) => ((await s.get("/api/me/profile")).body.skills as Array<{ name: string; tier: string; status: string; evidences: Array<{ source: string }> }>).find((x) => x.name === name)!;
const REAL = [SAID[0].slice(0, 60), SAID[1].slice(0, 60)]; // verbatim excerpts of what the student said

describe("mock interview skill signals", () => {
  it("a skill discussed in two verified quotes of a well-scored answer becomes project-backed, never verified", async () => {
    const s = await learner("Signal Sia");
    await interview(s, REAL);
    const redis = await skill(s, "Redis");
    expect(redis).toMatchObject({ tier: "project_backed" });
    expect(redis.status).not.toBe("verified");
    expect(redis.evidences[0]).toMatchObject({ source: "mock_interview" });
    expect((await skill(s, "SQL")).tier).toBe("claimed");
  });

  it("quotes the student never said are dropped, so a high score alone gives nothing", async () => {
    const s = await learner("Invent Ivy");
    await interview(s, ["I built a Redis cluster for the bank", "Redis sentinel failover is my specialty"]);
    expect((await skill(s, "Redis")).tier).toBe("claimed");
  });

  it("a score below 7 gives nothing", async () => {
    const s = await learner("Low Lou");
    await interview(s, REAL, 6);
    expect((await skill(s, "Redis")).tier).toBe("claimed");
  });

  it("deleting the transcript removes the quotes but not the skill tag", async () => {
    const s = await learner("Erase Ed");
    const id = await interview(s, REAL);
    expect((await s.del(`/api/aimock/sessions/${id}/interview/transcript`)).status).toBe(200);
    const ev = await h.inTenant(() => AiMockEvaluation.findOne({ sessionId: id }).lean());
    expect(JSON.stringify(ev!.data)).not.toContain("Redis to cache");
    expect((await skill(s, "Redis")).tier).toBe("project_backed");
  });

  it("evaluations saved before signals existed count as no evidence", async () => {
    const s = await learner("Old Olga");
    const id = (await s.post("/api/aimock/sessions").send({ config: CFG })).body.session.id as string;
    await h.inTenant(() => AiMockEvaluation.create({ sessionId: id, userId: s.id, kind: "interview", data: { categories: [] }, score: { percent: 80 } }));
    expect((await skill(s, "Redis")).tier).toBe("claimed");
  });

  it("an officer's applicant view never reveals the interview", async () => {
    const d = await h.inTenant(() => Drive.create({ company: "SigCo", roleTitle: "SDE", status: "published", deadline: new Date(Date.now() + 864e5), requiredSkills: ["Redis"], preferredSkills: [] }));
    const s = await learner("Private Pru");
    await interview(s, REAL);
    const app = await h.inTenant(() => Application.create({ userId: s.id, driveId: d._id, stage: "applied", stageHistory: [] }));
    const o = await loginAgent(h.app, "officer.a@demo.test");
    const proof = JSON.stringify((await o.get(`/api/drives/${d._id}/applications/${app._id}/proof`)).body);
    expect(proof).not.toMatch(/interview/i);
  });
});
