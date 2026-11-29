import { useSyncExternalStore } from "react";
import { API_URL } from "@/lib/api";

/**
 * Opt-in audio recording of the interview, kept OUTSIDE React on purpose. The room unmounts the moment the student ends
 * the interview and goes to the report; the recorder and the upload live in this module so navigating away can never
 * abort them. The report page reads `recordingStore` to show "Saving recording..." until the upload has finished.
 */

export type RecordingStatus = "idle" | "recording" | "saving" | "saved" | "failed";
export interface RecordingState { sessionId: string | null; status: RecordingStatus; error: string | null }

const MAX_BYTES = 25 * 1024 * 1024;
const TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

let state: RecordingState = { sessionId: null, status: "idle", error: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<RecordingState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
export const recordingStore = { get: () => state, subscribe: (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn)) };

/** The recording state for one session; "idle" for any other session. */
export function useRecordingStatus(sessionId: string): RecordingState {
  const s = useSyncExternalStore(recordingStore.subscribe, recordingStore.get, recordingStore.get);
  return s.sessionId === sessionId ? s : { sessionId, status: "idle", error: null };
}

let recorder: MediaRecorder | null = null;
let chunks: Blob[] = [];
let mime = "audio/webm";
let pending: Blob | null = null;

export const recordingSupported = (): boolean => typeof MediaRecorder !== "undefined";
export const isRecording = (): boolean => recorder !== null;

const warnLeaving = (e: BeforeUnloadEvent) => e.preventDefault(); // a hard reload during the upload would lose the audio

/** Starts recording a mix of the student's microphone (if any) and the interviewer's voice. Safe to call again after a reconnect. */
export function startRecording(sessionId: string, ctx: AudioContext, sources: { mic: MediaStream | null; interviewer: AudioNode | null }): void {
  if (!recordingSupported() || recorder) return;
  try {
    const dest = ctx.createMediaStreamDestination();
    if (sources.mic) ctx.createMediaStreamSource(sources.mic).connect(dest);
    sources.interviewer?.connect(dest);
    const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    recorder = new MediaRecorder(dest.stream, type ? { mimeType: type, audioBitsPerSecond: 32_000 } : undefined);
    mime = (recorder.mimeType || type || "audio/webm").split(";")[0];
    chunks = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.start(5000);
    set({ sessionId, status: "recording", error: null });
  } catch (e) {
    recorder = null;
    set({ sessionId, status: "failed", error: e instanceof Error ? e.message : "Recording could not start." });
  }
}

/** Stops recording and uploads what was captured. Returns once the upload has settled; callers do not have to wait. */
export async function finishRecording(): Promise<void> {
  const rec = recorder;
  if (!rec) return;
  recorder = null;
  await new Promise<void>((resolve) => {
    rec.onstop = () => resolve();
    try {
      if (rec.state === "inactive") resolve();
      else rec.stop();
    } catch {
      resolve();
    }
  });
  pending = new Blob(chunks, { type: mime });
  chunks = [];
  await upload();
}

async function upload(): Promise<void> {
  const sessionId = state.sessionId;
  const blob = pending;
  if (!sessionId || !blob) return;
  if (blob.size === 0) return set({ status: "idle" });
  if (blob.size > MAX_BYTES) return set({ status: "failed", error: "The recording is larger than 25 MB, so it was not saved." });
  set({ status: "saving", error: null });
  window.addEventListener("beforeunload", warnLeaving);
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(`${API_URL}/aimock/sessions/${sessionId}/interview/recording`, { method: "PUT", credentials: "include", headers: { "Content-Type": mime }, body: blob });
        if (res.ok) {
          pending = null;
          return set({ status: "saved" });
        }
        if (res.status >= 400 && res.status < 500 && res.status !== 429) return set({ status: "failed", error: "The server did not accept the recording." });
      } catch {
        /* network trouble: try again */
      }
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
    set({ status: "failed", error: "The recording could not be uploaded. You can try again." });
  } finally {
    window.removeEventListener("beforeunload", warnLeaving);
  }
}

/** For the report page's "Try again" button after a failed upload. */
export const retryUpload = (): Promise<void> => upload();
