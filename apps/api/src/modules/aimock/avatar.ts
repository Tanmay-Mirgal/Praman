import { randomUUID } from "node:crypto";
import WebSocket from "ws";

/**
 * Photoreal streaming interviewer through HeyGen LiveAvatar in LITE mode.
 * Praman keeps the conversation (LLM, Riva speech, barge-in, transcript). LiveAvatar only turns the audio we send
 * into lip-synced video, which the browser receives over LiveKit. The API key never leaves the server: the browser gets
 * only the short-lived LiveKit URL and client token for its own session.
 * Docs: https://docs.liveavatar.com/docs/lite-mode/overview
 */

const base = () => (process.env.LIVEAVATAR_BASE_URL || "https://api.liveavatar.com").replace(/\/$/, "");
export const AVATAR_RATE = 24000; // LITE mode wants PCM16 mono 24 kHz

export const avatarConfig = {
  get apiKey() {
    return process.env.LIVEAVATAR_API_KEY ?? "";
  },
  get sandbox() {
    return (process.env.LIVEAVATAR_SANDBOX ?? "false").toLowerCase() === "true";
  },
  get maxSessionSec() {
    const n = Number(process.env.LIVEAVATAR_MAX_SESSION_SEC ?? 1800);
    return this.sandbox ? Math.min(n, 60) : n; // sandbox sessions are capped at 60 s by the service
  },
  /** LIVEAVATAR_AVATARS = {"senior-swe":"<uuid>", ...}; LIVEAVATAR_AVATAR_ID is the default for any persona without one. */
  idFor(personaId: string): string {
    if (this.sandbox) return "dd73ea75-1218-4ef3-92ce-606d5f7fbc0a"; // the only avatar sandbox mode allows
    try {
      const map = JSON.parse(process.env.LIVEAVATAR_AVATARS || "{}") as Record<string, string>;
      if (map[personaId]) return map[personaId];
    } catch {
      /* malformed JSON is reported by avatarStatus */
    }
    return process.env.LIVEAVATAR_AVATAR_ID ?? "";
  },
};

export function avatarStatus(personaId?: string): { configured: boolean; reason?: string } {
  if ((process.env.LIVEAVATAR_ENABLED ?? "false").toLowerCase() !== "true") return { configured: false, reason: "LIVEAVATAR_ENABLED is not true (the 3D interviewer is used)" };
  if (!avatarConfig.apiKey) return { configured: false, reason: "LIVEAVATAR_API_KEY is not set" };
  if (personaId && !avatarConfig.idFor(personaId)) return { configured: false, reason: `no avatar id for ${personaId} (set LIVEAVATAR_AVATARS or LIVEAVATAR_AVATAR_ID)` };
  return { configured: true };
}

/** Linear resample of PCM16 mono little-endian. Speech at 22.05 kHz to 24 kHz is a mild change; linear is enough. */
export function resamplePcm16(input: Buffer, from: number, to: number): Buffer {
  if (from === to) return input;
  const n = Math.floor(input.length / 2);
  const outN = Math.floor((n * to) / from);
  const out = Buffer.alloc(outN * 2);
  for (let i = 0; i < outN; i++) {
    const pos = (i * from) / to;
    const i0 = Math.floor(pos);
    const i1 = Math.min(n - 1, i0 + 1);
    const f = pos - i0;
    const a = input.readInt16LE(i0 * 2);
    const b = input.readInt16LE(i1 * 2);
    out.writeInt16LE(Math.round(a + (b - a) * f), i * 2);
  }
  return out;
}

export interface AvatarEvents {
  onSpeakStarted(): void;
  onSpeakEnded(): void;
  onError(message: string): void;
}

export interface AvatarJoin {
  livekitUrl: string;
  livekitToken: string;
}

async function api<T>(path: string, init: { method?: string; headers: Record<string, string>; body?: unknown }): Promise<T> {
  const res = await fetch(`${base()}${path}`, {
    method: init.method ?? "POST",
    headers: { "content-type": "application/json", accept: "application/json", ...init.headers },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as { data?: T; message?: string };
  if (!res.ok) throw new Error(`LiveAvatar ${path} failed (${res.status}): ${json.message ?? "no detail"}`);
  return json.data as T;
}

/** One avatar session. Created per interview room, stopped when the room ends. */
export class AvatarSession {
  private ws: WebSocket | null = null;
  private sessionId = "";
  private sessionToken = "";
  private ready = false;
  private open = false; // an utterance is currently open (speak sent, not yet sealed)
  private pending: Buffer[] = [];
  private pendingBytes = 0;
  private keepAlive?: NodeJS.Timeout;
  private stopped = false;
  private utteranceId = "";

  constructor(private personaId: string, private events: AvatarEvents) {}

  /** Creates and starts the session and connects the audio socket. Rejects (without leaving anything running) on failure. */
  async start(): Promise<AvatarJoin> {
    const st = avatarStatus(this.personaId);
    if (!st.configured) throw new Error(st.reason);
    const mint = (maxSec: number) =>
      api<{ session_id: string; session_token: string }>("/v1/sessions/token", {
        headers: { "X-API-KEY": avatarConfig.apiKey },
        body: { mode: "LITE", avatar_id: avatarConfig.idFor(this.personaId), is_sandbox: avatarConfig.sandbox, video_settings: { quality: "high", encoding: "H264" }, max_session_duration: maxSec },
      });
    let tok: { session_id: string; session_token: string };
    try {
      tok = await mint(avatarConfig.maxSessionSec);
    } catch (e) {
      // The plan caps session length (free plans are short). Ask for what the plan allows rather than failing outright.
      const cap = /maximum allowed \((\d+)s\)/.exec(e instanceof Error ? e.message : "");
      if (!cap) throw e;
      console.warn(`[aimock-avatar] plan limits sessions to ${cap[1]}s; the video interviewer will end then and the 3D one takes over`);
      tok = await mint(Number(cap[1]));
    }
    this.sessionId = tok.session_id;
    this.sessionToken = tok.session_token;
    try {
      const started = await api<{ livekit_url: string; livekit_client_token: string; ws_url?: string }>("/v1/sessions/start", { headers: { Authorization: `Bearer ${this.sessionToken}` } });
      if (!started.ws_url) throw new Error("LiveAvatar did not return an audio socket URL");
      await this.connect(started.ws_url);
      this.keepAlive = setInterval(() => this.cmd("session.keep_alive"), 60_000);
      return { livekitUrl: started.livekit_url, livekitToken: started.livekit_client_token };
    } catch (e) {
      await this.stop();
      throw e;
    }
  }

  private connect(url: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      this.ws = ws;
      const timer = setTimeout(() => reject(new Error("LiveAvatar audio socket timed out")), 10_000);
      ws.on("message", (raw) => {
        let m: { type?: string; state?: string; new_state?: string; error?: { message?: string } };
        try {
          m = JSON.parse(String(raw));
        } catch {
          return;
        }
        if (m.type === "session.state_updated" && (m as { state?: string }).state === "connected" && !this.ready) {
          this.ready = true;
          clearTimeout(timer);
          resolve();
        } else if (m.type === "agent.speak_started") this.events.onSpeakStarted();
        else if (m.type === "agent.speak_ended") this.events.onSpeakEnded();
        else if (m.type === "error") this.events.onError(m.error?.message ?? "avatar error");
      });
      ws.on("error", (e) => {
        clearTimeout(timer);
        if (!this.ready) reject(e);
        else this.events.onError(e.message);
      });
      ws.on("close", () => {
        clearTimeout(timer);
        if (!this.ready) reject(new Error("LiveAvatar audio socket closed before it was ready"));
      });
    });
  }

  private cmd(type: string, extra: Record<string, unknown> = {}): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type, event_id: randomUUID(), ...extra }));
  }

  private carry: number | null = null;

  /** Takes a raw TTS chunk (any rate), restores sample alignment across chunk boundaries and resamples it to 24 kHz. */
  speakTts(chunk: Buffer, fromRate: number): void {
    let buf = chunk;
    if (this.carry !== null) {
      buf = Buffer.concat([Buffer.from([this.carry]), chunk]);
      this.carry = null;
    }
    if (buf.length % 2) {
      this.carry = buf[buf.length - 1];
      buf = buf.subarray(0, buf.length - 1);
    }
    if (buf.length) this.speak(resamplePcm16(buf, fromRate, AVATAR_RATE));
  }

  /** Buffers PCM16 24 kHz and sends it in chunks of about half a second so the avatar always has audio to animate. */
  speak(pcm24k: Buffer): void {
    if (this.stopped) return;
    this.pending.push(pcm24k);
    this.pendingBytes += pcm24k.length;
    if (this.pendingBytes >= AVATAR_RATE) this.flush(); // AVATAR_RATE bytes = 0.5 s of 24 kHz PCM16
  }

  private flush(): void {
    if (!this.pendingBytes) return;
    const audio = Buffer.concat(this.pending).toString("base64");
    this.pending = [];
    this.pendingBytes = 0;
    if (!this.open) {
      this.open = true;
      this.utteranceId = randomUUID();
      this.cmd("agent.speak", { event_id: this.utteranceId, audio });
    } else {
      this.cmd("agent.speak", { audio });
    }
  }

  /** Seals the utterance after the last sentence of a turn. */
  speakEnd(): void {
    if (this.stopped) return;
    this.flush();
    if (this.open) this.cmd("agent.speak_end");
    this.open = false;
  }

  /** Barge-in: the student started talking. */
  interrupt(): void {
    this.pending = [];
    this.pendingBytes = 0;
    this.open = false;
    this.cmd("agent.interrupt");
  }

  listening(on: boolean): void {
    this.cmd(on ? "agent.start_listening" : "agent.stop_listening");
  }

  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    if (this.keepAlive) clearInterval(this.keepAlive);
    try {
      this.ws?.close();
    } catch {
      /* already closed */
    }
    if (this.sessionId && this.sessionToken) {
      try {
        await api("/v1/sessions/stop", { headers: { Authorization: `Bearer ${this.sessionToken}` }, body: { session_id: this.sessionId, reason: "USER_CLOSED" } });
      } catch (e) {
        console.error("[aimock-avatar] stop failed", e instanceof Error ? e.message : e);
      }
    }
  }
}

let previewCache: { at: number; byId: Map<string, string> } | null = null;

/** Preview image per persona from the public avatar list (cached for an hour). Empty when LiveAvatar is not configured or unreachable. */
export async function avatarPreviews(personaIds: string[]): Promise<Record<string, string>> {
  if (!avatarStatus().configured) return {};
  try {
    if (!previewCache || Date.now() - previewCache.at > 3_600_000) {
      const byId = new Map<string, string>();
      for (let page = 1; page <= 5; page++) {
        const res = await fetch(`${base()}/v1/avatars/public?page=${page}&page_size=100`, { headers: { "X-API-KEY": avatarConfig.apiKey }, signal: AbortSignal.timeout(8000) });
        const json = (await res.json()) as { data?: { next?: string | null; results?: Array<{ id: string; preview_url?: string }> } };
        for (const a of json.data?.results ?? []) if (a.preview_url) byId.set(a.id, a.preview_url);
        if (!json.data?.next) break;
      }
      previewCache = { at: Date.now(), byId };
    }
    const out: Record<string, string> = {};
    for (const id of personaIds) {
      const url = previewCache.byId.get(avatarConfig.idFor(id));
      if (url) out[id] = url;
    }
    return out;
  } catch {
    return {};
  }
}
