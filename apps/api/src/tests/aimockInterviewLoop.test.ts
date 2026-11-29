import { describe, expect, it } from "vitest";
import { AiMockMessage, AiMockSession } from "../db/models";
import { waitForJobs } from "../modules/aimock/session";
import { fakeLlm } from "./aimockFakes";
import { useMockHarness, type Student } from "./aimockHarness";

const h = useMockHarness();
const WORDS = "I would shard the database and put a cache in front of it to keep the read latency low for most users";
const STRONG = `${WORDS} while measuring the hit rate carefully`; // 18+ words: triaged as strong
const OK = "I used WebSockets to synchronise changes between collaborators in my editor."; // 12 words: ok
const WEAK = "Not sure."; // weak
const interview = async (id: string) => (await h.inTenant(() => AiMockSession.findById(id).lean()))!.rounds!.interview as { machine?: { stage: string; questionIndex: number; followUpsOnCurrent: number; wrapReason: string | null }; plannedSec: number };
const cues = () => fakeLlm.calls.filter((c) => c.kind === "interview_turn").map((c) => c.cue);
const state = async (s: Student, id: string) => (await h.sessionOf(s, id)).state as string;

async function join(name: string, over: Record<string, unknown> = {}) {
  const s = await h.student(name);
  const id = await h.toLobby(s, over);
  const c = await h.connect(s, id);
  c.send({ t: "hello" });
  await c.wait((e) => e.t === "ai_done");
  return { s, id, c };
}
/** Sends one answer and waits for the interviewer's whole reply. */
async function say(c: Awaited<ReturnType<typeof join>>["c"], id: string, text: string, via: "turn" | "chat" = "turn") {
  const from = c.events.length;
  c.send({ t: via, id: `${via}-${from}-${text.length}`, text });
  return c.wait((e) => e.t === "ai_done", from);
}

describe("the end-session loop (reproduction)", () => {
  it("a model that sets end:true on its greeting must not end the interview", async () => {
    fakeLlm.forceEnd = true;
    const { s, id, c } = await join("Loop Lou");
    expect(c.events.find((e) => e.t === "ai_done")).toMatchObject({ closing: false });
    c.send({ t: "playback_done", turn: -1 });
    await new Promise((r) => setTimeout(r, 400));
    expect(await state(s, id)).toBe("INTERVIEW_IN_PROGRESS");
    expect(c.events.some((e) => e.t === "ended")).toBe(false);
    c.close();
  });

  it("meta JSON that arrives without the marker is never spoken", async () => {
    fakeLlm.metaWithoutMarker = true;
    const { c } = await join("Meta Mia");
    expect(c.aiText()).toContain("introduce yourself");
    expect(c.aiText()).not.toMatch(/phase|answerQuality|covered|difficulty/);
    c.close();
  });
});

describe("Round 3: the question loop", () => {
  it("greets once, asks question 1 and then listens", async () => {
    const { id, c } = await join("Greet Gus");
    expect(cues()).toEqual(["GREET"]);
    expect(await h.inTenant(() => AiMockMessage.countDocuments({ sessionId: id, role: "interviewer" }))).toBe(1);
    expect((await interview(id)).machine).toMatchObject({ stage: "LISTENING_OR_TYPING", questionIndex: 1, followUpsOnCurrent: 0 });
    expect(c.events.find((e) => e.t === "stage")).toMatchObject({ stage: "GREETING" });
    c.close();
  });

  it("a weak answer gets exactly one follow-up, then the next question", async () => {
    const { id, c } = await join("Follow Fay");
    await say(c, id, WEAK);
    await say(c, id, OK);
    await say(c, id, OK);
    expect(cues()).toEqual(["GREET", "FOLLOW-UP", "NEXT QUESTION", "FOLLOW-UP"]);
    expect((await interview(id)).machine).toMatchObject({ questionIndex: 2, followUpsOnCurrent: 1 });
    c.close();
  });

  it("a strong answer moves straight on, and reaching the question limit produces one closing turn", async () => {
    const { s, id, c } = await join("Limit Len"); // short = 10 minutes = at most 4 questions
    for (let i = 0; i < 3; i++) await say(c, id, STRONG);
    expect(cues()).toEqual(["GREET", "NEXT QUESTION", "NEXT QUESTION", "NEXT QUESTION"]);
    const last = await say(c, id, STRONG);
    expect(last).toMatchObject({ closing: true });
    expect(cues().at(-1)).toBe("WRAP UP");
    expect(cues().filter((x) => x === "WRAP UP")).toHaveLength(1);
    c.send({ t: "playback_done", turn: -1 });
    await c.wait((e) => e.t === "ended");
    await h.waitState(s, id, "COMPLETED");
    await waitForJobs();
  });

  it("time running out wraps up once and the goodbye is never repeated", async () => {
    const { s, id, c } = await join("Time Tia");
    await h.inTenant(() => AiMockSession.updateOne({ _id: id }, { $set: { "rounds.interview.startedAt": new Date(Date.now() - 3600_000) } }));
    const reply = await say(c, id, OK);
    expect(reply).toMatchObject({ closing: true });
    expect(cues().filter((x) => x === "WRAP UP")).toHaveLength(1);
    c.send({ t: "playback_done", turn: -1 });
    await c.wait((e) => e.t === "ended");
    expect(cues().filter((x) => x === "WRAP UP")).toHaveLength(1);
    await h.waitState(s, id, "COMPLETED");
  });

  it("chat answers are saved once with their source, echoed to the client, and a replayed id is ignored", async () => {
    const { id, c } = await join("Chat Cal");
    const from = c.events.length;
    c.send({ t: "chat", id: "chat-1", text: OK });
    c.send({ t: "chat", id: "chat-1", text: "a replay of the same message must do nothing" });
    await c.wait((e) => e.t === "ai_done", from);
    const echoes = c.events.slice(from).filter((e) => e.t === "student_msg");
    expect(echoes).toHaveLength(1);
    expect(echoes[0]).toMatchObject({ text: OK, source: "chat" });
    const rows = await h.inTenant(() => AiMockMessage.find({ sessionId: id, role: "student" }).lean());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ text: OK, source: "chat" });
    await say(c, id, OK, "turn");
    expect((await h.inTenant(() => AiMockMessage.find({ sessionId: id, role: "student" }).sort({ seq: 1 }).lean())).map((m) => m.source)).toEqual(["chat", "voice"]);
    c.close();
  });

  it("a chat answer sent while the interviewer is still talking interrupts it and is answered once", async () => {
    const s = await h.student("Talk Tom");
    const id = await h.toLobby(s);
    const c = await h.connect(s, id);
    c.send({ t: "hello" });
    await c.wait((e) => e.t === "ai_text");
    c.send({ t: "chat", id: "early", text: OK });
    await c.wait((e) => e.t === "student_msg");
    await c.wait((e) => e.t === "ai_done" && c.events.filter((x) => x.t === "student_msg").length === 1 && c.events.indexOf(e) > c.events.findIndex((x) => x.t === "student_msg"));
    expect(await h.inTenant(() => AiMockMessage.countDocuments({ sessionId: id, role: "student" }))).toBe(1);
    expect(cues().filter((x) => x === "FOLLOW-UP" || x === "NEXT QUESTION")).toHaveLength(1);
    c.close();
  });

  it("two answers sent back to back are answered once, and the room never claims to be listening mid-reply", async () => {
    const { id, c } = await join("Burst Bo");
    const from = c.events.length;
    c.send({ t: "chat", id: "burst-1", text: OK });
    c.send({ t: "chat", id: "burst-2", text: STRONG });
    await c.wait((e) => e.t === "ai_done", from);
    await new Promise((r) => setTimeout(r, 300));
    const seen = c.events.slice(from);
    const done = seen.findIndex((e) => e.t === "ai_done");
    expect(seen.slice(0, done).some((e) => e.t === "state" && e.state === "listening")).toBe(false);
    expect(seen.filter((e) => e.t === "ai_done")).toHaveLength(1);
    expect(cues().filter((x) => x !== "GREET")).toHaveLength(1);
    expect(await h.inTenant(() => AiMockMessage.countDocuments({ sessionId: id, role: "student" }))).toBe(2);
    c.close();
  });

  it("a goodbye that fails at the question limit does not strand the interview in WRAPPING_UP", async () => {
    const { s, id, c } = await join("Fail Fin"); // short = at most 4 questions, plenty of time left
    for (let i = 0; i < 3; i++) await say(c, id, STRONG);
    fakeLlm.failCue = "WRAP UP";
    c.send({ t: "turn", id: "last-1", text: STRONG });
    await c.wait((e) => e.t === "ended");
    await h.waitState(s, id, "COMPLETED");
  });

  it("closing the room over REST ends a live interview", async () => {
    const { s, id, c } = await join("Rest Rae");
    expect((await s.post(`/api/aimock/sessions/${id}/interview/end`).send({})).status).toBe(200);
    await c.wait((e) => e.t === "ended");
    await h.waitState(s, id, "COMPLETED");
  });

  it("a session saved before the state machine existed resumes without greeting again", async () => {
    const { s, id, c } = await join("Legacy Leo");
    await say(c, id, OK);
    c.close();
    await h.inTenant(() => AiMockSession.updateOne({ _id: id }, { $unset: { "rounds.interview.machine": 1 } }));
    const c2 = await h.connect(s, id);
    c2.send({ t: "hello" });
    await c2.wait((e) => e.t === "ready");
    await c2.wait((e) => e.t === "ai_done");
    expect(cues()).toEqual(["GREET", "FOLLOW-UP", "RESUME"]);
    expect((await interview(id)).machine).toMatchObject({ stage: "LISTENING_OR_TYPING" });
    c2.close();
  });

  it("a chat-only interview (no microphone) gets a ticket, but transcript consent stays required", async () => {
    const s = await h.student("Chat Only Cho");
    const id = await h.toLobby(s);
    const ticket = (consent: Record<string, unknown>) => s.post(`/api/aimock/sessions/${id}/interview/ticket`).send({ consent });
    expect((await ticket({ microphone: false, storeTranscript: false })).status).toBe(400);
    expect((await ticket({ microphone: false, storeTranscript: true, camera: false })).status).toBe(200);
  });

  it("interviewMinutes overrides the planned time; omitting it keeps the length preset", async () => {
    const a = await h.student("Minutes Mo");
    const idA = (await a.post("/api/aimock/sessions").send({ config: { role: "Full-Stack Developer", difficulty: "intermediate", persona: "senior-swe", language: "python", length: "short", interviewMinutes: 20 } })).body.session.id as string;
    expect((await interview(idA)).plannedSec).toBe(1200);
    const b = await h.student("Minutes Bo");
    const idB = (await b.post("/api/aimock/sessions").send({ config: { role: "Full-Stack Developer", difficulty: "intermediate", persona: "senior-swe", language: "python", length: "short" } })).body.session.id as string;
    expect((await interview(idB)).plannedSec).toBe(600);
    expect((await a.post("/api/aimock/sessions").send({ config: { role: "Full-Stack Developer", difficulty: "intermediate", persona: "senior-swe", language: "python", length: "short", interviewMinutes: 7 } })).status).toBe(400);
  });
});
