import type { Readable } from "node:stream";
import mongoose from "mongoose";
import { getTenantId } from "../../db/context";
import { AiMockSession } from "../../db/models";
import { AppError } from "../../util/errors";
import type { SessionDoc } from "./session";

/**
 * Opt-in audio recording of the interview, kept in MongoDB GridFS. GridFS is not a Mongoose model, so the tenant plugin
 * does not guard it: every route resolves the session through the tenant-scoped `ownSession` first, and each file carries
 * tenantId / userId / sessionId metadata so erase and delete can find it. Audio only, never video.
 */

export const MAX_RECORDING_BYTES = 25 * 1024 * 1024;
/** How much of a refused body is read and thrown away so the client can still see the error; past it the connection is cut. */
export const DRAIN_SLACK_BYTES = 5 * 1024 * 1024;
export const RECORDING_MIMES = ["audio/webm", "audio/ogg", "audio/mp4"];
const BUCKET = "aimock_recordings";

const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db!, { bucketName: BUCKET });
const chunks = () => mongoose.connection.db!.collection(`${BUCKET}.chunks`);
const files = () => mongoose.connection.db!.collection(`${BUCKET}.files`);

/** "audio/webm;codecs=opus" -> "audio/webm" */
export const baseMime = (contentType: string | undefined): string => (contentType ?? "").split(";")[0].trim().toLowerCase();

export async function deleteRecording(sessionId: unknown): Promise<void> {
  const b = bucket();
  for (const f of await files().find({ "metadata.sessionId": String(sessionId) }).toArray()) await b.delete(f._id);
}
export async function deleteRecordingsForUser(userId: string): Promise<void> {
  const b = bucket();
  for (const f of await files().find({ "metadata.userId": userId }).toArray()) await b.delete(f._id);
}

/** Streams the request body into GridFS. The earlier recording is replaced only once the new one is fully stored. */
export async function saveRecording(session: SessionDoc, body: Readable, mime: string): Promise<{ bytes: number }> {
  const sessionId = String(session._id);
  const up = bucket().openUploadStream(sessionId, { contentType: mime, metadata: { tenantId: getTenantId(), userId: String(session.userId), sessionId } });
  let bytes = 0;
  let failed = false;
  await new Promise<void>((resolve, reject) => {
    // Any failure removes what was already written: chunks without a files document could never be found by an erase.
    const fail = (err: Error) => {
      if (failed) return;
      failed = true;
      body.unpipe(up);
      body.resume();
      // Reject once the half-written chunks are gone; abort() can race a chunk insert that is still in flight, so sweep again.
      void up.abort().catch(() => undefined).then(() => new Promise((r) => setTimeout(r, 50))).then(() => chunks().deleteMany({ files_id: up.id })).catch(() => undefined).finally(() => reject(err));
    };
    body.on("data", (c: Buffer) => {
      bytes += c.length;
      if (bytes > MAX_RECORDING_BYTES + DRAIN_SLACK_BYTES) body.destroy();
      else if (bytes > MAX_RECORDING_BYTES) fail(new AppError(413, "recording_too_large", "The recording is larger than 25 MB."));
    });
    body.on("error", fail);
    body.on("close", () => body.readableEnded || fail(new Error("The upload was interrupted.")));
    up.on("error", fail);
    up.on("finish", () => resolve());
    body.pipe(up);
  });
  const b = bucket();
  for (const f of await files().find({ "metadata.sessionId": sessionId, _id: { $ne: up.id } }).toArray()) await b.delete(f._id);
  await AiMockSession.updateOne({ _id: session._id }, { $set: { "rounds.interview.recording": { fileId: String(up.id), bytes, mime, savedAt: new Date() } } });
  return { bytes };
}

export interface RecordingStream { stream: Readable; bytes: number; mime: string; start: number; end: number }

/** The stored recording, or just the byte range asked for (`end` inclusive). Null when there is none. */
export async function openRecording(session: SessionDoc, range?: { start: number; end?: number }): Promise<RecordingStream | null> {
  const f = await files().findOne({ "metadata.sessionId": String(session._id) });
  if (!f) return null;
  const bytes = Number(f.length);
  const start = Math.min(range?.start ?? 0, Math.max(0, bytes - 1));
  const end = Math.min(range?.end ?? bytes - 1, bytes - 1);
  return { stream: bucket().openDownloadStream(f._id, { start, end: end + 1 }), bytes, mime: String(f.contentType ?? "audio/webm"), start, end };
}

/** What the report says about the recording. */
export function recordingInfo(session: SessionDoc): { available: boolean; bytes?: number; mime?: string } {
  const r = session.rounds?.interview?.recording as { bytes?: number; mime?: string } | undefined;
  return r?.bytes ? { available: true, bytes: r.bytes, mime: r.mime } : { available: false };
}
