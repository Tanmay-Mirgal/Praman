import mongoose from "mongoose";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { AiMockSession } from "../db/models";
import { saveRecording } from "../modules/aimock/recording";
import { waitForJobs } from "../modules/aimock/session";
import { useMockHarness, type Student } from "./aimockHarness";

const h = useMockHarness();
const files = () => mongoose.connection.db!.collection("aimock_recordings.files");
const audio = (n: number) => Buffer.from(Array.from({ length: n }, (_, i) => i % 251));
const upload = (s: Student, id: string, body: Buffer, type = "audio/webm") => s.put(`/api/aimock/sessions/${id}/interview/recording`).set("Content-Type", type).send(body);
const download = (s: Student, id: string, range?: string) => {
  const r = s.get(`/api/aimock/sessions/${id}/interview/recording`).buffer(true).parse((res, cb) => {
    const chunks: Buffer[] = [];
    res.on("data", (c: Buffer) => chunks.push(c));
    res.on("end", () => cb(null, Buffer.concat(chunks)));
  });
  return range ? r.set("Range", range) : r;
};

/** A student who has joined the interview room; with `record` they consented to audio recording. */
async function inRoom(name: string, record: boolean) {
  const s = await h.student(name);
  const id = await h.toLobby(s);
  const c = await h.connect(s, id, record ? { recordAudio: true } : {});
  c.send({ t: "hello" });
  await c.wait((e) => e.t === "ai_done");
  return { s, id, c };
}
async function finish(s: Student, id: string, c: { send(o: Record<string, unknown>): void; wait(p: (e: Record<string, unknown>) => boolean): Promise<unknown> }) {
  c.send({ t: "end" });
  await c.wait((e) => e.t === "ended");
  await h.waitState(s, id, "COMPLETED");
  await waitForJobs();
}

describe("opt-in audio recording", () => {
  it("records consent only when the student ticks it, and defaults to no", async () => {
    const a = await inRoom("Rec Off", false);
    const b = await inRoom("Rec On", true);
    const consent = async (id: string) => (await h.inTenant(() => AiMockSession.findById(id).lean()))!.rounds!.interview!.consent as { recordAudio?: boolean };
    expect((await consent(a.id)).recordAudio).toBe(false);
    expect((await consent(b.id)).recordAudio).toBe(true);
    a.c.close();
    b.c.close();
  });

  it("refuses an upload without recording consent, and before the interview has started", async () => {
    const a = await inRoom("No Consent", false);
    const r = await upload(a.s, a.id, audio(100));
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("recording_not_consented");
    const s = await h.student("Too Early");
    const id = await h.toLobby(s);
    await s.post(`/api/aimock/sessions/${id}/interview/ticket`).send({ consent: { microphone: true, storeTranscript: true, recordAudio: true } });
    expect((await upload(s, id, audio(100))).status).toBe(409); // still in the lobby
    a.c.close();
  });

  it("stores the audio in GridFS under the student's tenant, streams it back with Range support, and lists it on the report", async () => {
    const { s, id, c } = await inRoom("Rec Ray", true);
    const bytes = audio(3000);
    const up = await upload(s, id, bytes);
    expect(up.status).toBe(200);
    expect(up.body).toMatchObject({ bytes: 3000 });
    const meta = (await files().findOne({ "metadata.sessionId": id }))!;
    expect(meta.metadata).toMatchObject({ tenantId: h.tenant(), sessionId: id, userId: s.id });

    const full = await download(s, id);
    expect(full.status).toBe(200);
    expect(full.headers["content-type"]).toContain("audio/webm");
    expect(Buffer.compare(full.body, bytes)).toBe(0);
    const part = await download(s, id, "bytes=100-199");
    expect(part.status).toBe(206);
    expect(part.headers["content-range"]).toBe("bytes 100-199/3000");
    expect(Buffer.compare(part.body, bytes.subarray(100, 200))).toBe(0);

    await finish(s, id, c);
    expect((await s.get(`/api/aimock/sessions/${id}/report`)).body.report.recording).toEqual({ available: true, bytes: 3000, mime: "audio/webm" });
    expect((await upload(s, id, audio(50))).status).toBe(200); // the upload may complete after the interview has ended
    expect(await files().countDocuments({ "metadata.sessionId": id })).toBe(1); // a new upload replaces the old
  });

  it("is invisible to other students and other colleges", async () => {
    const { s, id, c } = await inRoom("Own Ola", true);
    await upload(s, id, audio(200));
    for (const other of [await h.student("Snoop Sam"), await h.studentB("Snoop Bea")]) {
      expect((await download(other, id)).status).toBe(404);
      expect((await upload(other, id, audio(10))).status).toBe(404);
    }
    c.close();
  });

  it("rejects non-audio types and anything over 25 MB", async () => {
    const { s, id, c } = await inRoom("Limit Lou", true);
    expect((await upload(s, id, Buffer.from("not audio"), "text/plain")).status).toBe(415);
    const big = await upload(s, id, Buffer.alloc(25 * 1024 * 1024 + 1, 1));
    expect(big.status).toBe(413);
    expect(await files().countDocuments({ "metadata.sessionId": id })).toBe(0);
    c.close();
  });

  it("is deleted with the attempt and with an account erase, and is listed (without bytes) in the data export", async () => {
    const { s, id, c } = await inRoom("Erase Eve", true);
    await upload(s, id, audio(500));
    await finish(s, id, c);
    const exported = (await s.get("/api/me/export")).body;
    const sess = (exported.aiMockInterviews.sessions as Array<{ _id: string; rounds: { interview: { recording?: { bytes: number } } } }>).find((x) => String(x._id) === id)!;
    expect(sess.rounds.interview.recording).toMatchObject({ bytes: 500 });
    expect(JSON.stringify(exported)).not.toContain(audio(64).toString("base64"));

    expect((await s.del(`/api/aimock/sessions/${id}`)).status).toBe(200);
    expect(await files().countDocuments({ "metadata.sessionId": id })).toBe(0);

    const t = await inRoom("Erase Tom", true);
    await upload(t.s, t.id, audio(300));
    t.c.close();
    expect(await files().countDocuments({ "metadata.userId": t.s.id })).toBe(1);
    expect((await t.s.post("/api/me/erase").send({ confirm: "ERASE" })).status).toBe(200);
    expect(await files().countDocuments({ "metadata.userId": t.s.id })).toBe(0);
  });

  it("an upload the client abandons leaves no audio behind, and a failed re-upload keeps the earlier recording", async () => {
    const { s, id, c } = await inRoom("Abort Abe", true);
    expect((await upload(s, id, audio(800))).status).toBe(200);
    const before = (await files().findOne({ "metadata.sessionId": id }))!._id;
    const chunks = () => mongoose.connection.db!.collection("aimock_recordings.chunks");
    const chunksBefore = await chunks().countDocuments();
    const session = (await h.inTenant(() => AiMockSession.findById(id)))!;
    const body = new PassThrough();
    const attempt = h.inTenant(() => saveRecording(session, body, "audio/webm")).then(() => "saved", (e: Error) => e.message);
    body.write(audio(400000)); // enough to be flushed into GridFS chunks
    await new Promise((r) => setTimeout(r, 100));
    body.destroy(); // the connection dropped mid-upload
    expect(await Promise.race([attempt, new Promise((r) => setTimeout(() => r("hung"), 3000))])).not.toBe("saved");
    expect(await attempt).not.toBe("hung");
    const left = await files().find({ "metadata.sessionId": id }).toArray();
    expect(left.map((f) => String(f._id))).toEqual([String(before)]);
    expect(await chunks().countDocuments()).toBe(chunksBefore); // nothing of the abandoned upload is left
    expect((await h.inTenant(() => AiMockSession.findById(id).lean()))!.rounds!.interview!.recording).toMatchObject({ bytes: 800 });
    c.close();
  });

  it("deleting the transcript deletes the audio of the same conversation", async () => {
    const { s, id, c } = await inRoom("Wipe Wen", true);
    await upload(s, id, audio(600));
    await finish(s, id, c);
    expect((await s.get(`/api/aimock/sessions/${id}/report`)).body.report.recording.available).toBe(true);
    expect((await s.del(`/api/aimock/sessions/${id}/interview/transcript`)).status).toBe(200);
    expect(await files().countDocuments({ "metadata.sessionId": id })).toBe(0);
    expect((await s.get(`/api/aimock/sessions/${id}/report`)).body.report.recording.available).toBe(false);
    expect((await download(s, id)).status).toBe(404);
  });
});
