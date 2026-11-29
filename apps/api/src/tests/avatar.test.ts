import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";
import { AVATAR_RATE, AvatarSession, avatarStatus, resamplePcm16 } from "../modules/aimock/avatar";

/** A stand-in for the LiveAvatar service: REST for token/start/stop and the LITE audio WebSocket. It records what it receives. */
let server: http.Server;
let wss: WebSocketServer;
const rest: Array<{ path: string; auth: string; body: Record<string, unknown> }> = [];
const frames: Array<Record<string, unknown>> = [];
const sockets: import("ws").WebSocket[] = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      rest.push({ path: req.url ?? "", auth: String(req.headers["x-api-key"] ?? req.headers.authorization ?? ""), body });
      res.setHeader("content-type", "application/json");
      const port = (server.address() as AddressInfo).port;
      if (req.url === "/v1/sessions/token") res.end(JSON.stringify({ code: 100, data: { session_id: "sess-1", session_token: "tok-1" } }));
      else if (req.url === "/v1/sessions/start") res.end(JSON.stringify({ code: 100, data: { session_id: "sess-1", livekit_url: "wss://lk.example", livekit_client_token: "client-tok", ws_url: `ws://127.0.0.1:${port}/ws` } }));
      else res.end(JSON.stringify({ code: 100, data: null }));
    });
  });
  wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => wss.handleUpgrade(req, socket, head, (ws) => {
    sockets.push(ws);
    ws.on("message", (m) => frames.push(JSON.parse(String(m))));
    ws.send(JSON.stringify({ type: "session.state_updated", state: "connected" }));
  }));
  await new Promise<void>((r) => server.listen(0, r));
  process.env.LIVEAVATAR_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.LIVEAVATAR_ENABLED = "true";
  process.env.LIVEAVATAR_API_KEY = "test-key";
  process.env.LIVEAVATAR_AVATAR_ID = "avatar-uuid";
});
afterAll(() => {
  delete process.env.LIVEAVATAR_ENABLED;
  delete process.env.LIVEAVATAR_API_KEY;
  delete process.env.LIVEAVATAR_AVATAR_ID;
  delete process.env.LIVEAVATAR_BASE_URL;
  wss.close();
  server.close();
});

const tone = (ms: number, rate: number) => {
  const n = Math.round((ms / 1000) * rate);
  const b = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 8) * 12000), i * 2);
  return b;
};

describe("LiveAvatar adapter", () => {
  it("resamples 22.05 kHz speech to 24 kHz with the right length and level", () => {
    const out = resamplePcm16(tone(1000, 22050), 22050, AVATAR_RATE);
    expect(out.length / 2).toBeCloseTo(24000, -1);
    const peak = Math.max(...Array.from({ length: 2000 }, (_, i) => Math.abs(out.readInt16LE(i * 2))));
    expect(peak).toBeGreaterThan(11000);
    expect(peak).toBeLessThan(12100);
  });

  it("reports why it is unavailable instead of pretending", () => {
    const key = process.env.LIVEAVATAR_API_KEY;
    delete process.env.LIVEAVATAR_API_KEY;
    expect(avatarStatus("senior-swe")).toEqual({ configured: false, reason: "LIVEAVATAR_API_KEY is not set" });
    process.env.LIVEAVATAR_API_KEY = key;
    expect(avatarStatus("senior-swe").configured).toBe(true);
  });

  it("creates the session with the key on the server, streams audio in order, interrupts and stops", async () => {
    rest.length = 0;
    frames.length = 0;
    let started = 0;
    let ended = 0;
    const a = new AvatarSession("senior-swe", { onSpeakStarted: () => started++, onSpeakEnded: () => ended++, onError: () => undefined });
    const join = await a.start();
    expect(join).toEqual({ livekitUrl: "wss://lk.example", livekitToken: "client-tok" }); // only the browser-safe values
    expect(rest[0]).toMatchObject({ path: "/v1/sessions/token", auth: "test-key" });
    expect(rest[0].body).toMatchObject({ mode: "LITE", avatar_id: "avatar-uuid", is_sandbox: false });
    expect(rest[1]).toMatchObject({ path: "/v1/sessions/start", auth: "Bearer tok-1" });

    // 1.2 s of speech in odd-sized chunks: the first speak opens an utterance, later ones append, speak_end seals it
    const pcm = tone(1200, 22050);
    for (let i = 0; i < pcm.length; i += 3001) a.speakTts(pcm.subarray(i, i + 3001), 22050);
    a.speakEnd();
    await new Promise((r) => setTimeout(r, 100));
    const types = frames.map((f) => f.type);
    expect(types[0]).toBe("agent.speak");
    expect(types.at(-1)).toBe("agent.speak_end");
    expect(types.filter((t) => t === "agent.speak").length).toBeGreaterThanOrEqual(2);
    const bytes = frames.filter((f) => f.type === "agent.speak").reduce((n, f) => n + Buffer.from(String(f.audio), "base64").length, 0);
    expect(bytes / 2).toBeGreaterThan(28000); // about 1.2 s at 24 kHz
    expect(bytes / 2).toBeLessThan(29600);

    a.speakTts(tone(300, 22050), 22050);
    a.interrupt();
    await new Promise((r) => setTimeout(r, 50));
    expect(frames.at(-1)?.type).toBe("agent.interrupt");

    sockets[0].send(JSON.stringify({ type: "agent.speak_started" }));
    sockets[0].send(JSON.stringify({ type: "agent.speak_ended" }));
    await new Promise((r) => setTimeout(r, 50));
    expect([started, ended]).toEqual([1, 1]);

    await a.stop();
    expect(rest.at(-1)).toMatchObject({ path: "/v1/sessions/stop", auth: "Bearer tok-1", body: { session_id: "sess-1" } });
  });
});
