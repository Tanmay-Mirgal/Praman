import type { WebSocket, RawData } from "ws";
import { personaById, phaseAt } from "@praman/shared";
import { AiMockMessage, AiMockSession } from "../../db/models";
import { append } from "../audit/audit";
import { type InterviewContext } from "./context";
import { CUES, interviewerSystem, parseMeta, speakable, studentContent, TurnStream, type TurnMeta } from "./interviewer";
import { llmStream } from "./llm";
import { startEvaluation } from "./evaluation";
import { PERSONA_VOICES, getTts, openAsr, speechStatus, type AsrStream } from "./speech";
import { AvatarSession, avatarStatus } from "./avatar";
import { chargeLlm, errMessage, transition } from "./session";

/**
 * Real-Time Interview Orchestrator. One Room per WebSocket connection.
 *
 *   student speech (browser VAD + streaming STT) -> "turn" event with the final text
 *   -> conversation memory (DB) + interview context -> streaming LLM (spoken text first, META after)
 *   -> sentence-by-sentence streaming TTS (Riva) -> PCM chunks to the browser -> lip-sync + playback.
 *
 * Every next question is generated from the actual conversation so far; nothing is pre-written.
 */

type RoomState = "idle" | "thinking" | "speaking" | "listening";
type CueName = keyof typeof CUES;

const SILENCE_NUDGE_MS = 28_000;
const MAX_NUDGES = 2;
const HISTORY_LIMIT = 44;
const TIME_UP_GRACE_SEC = 150;

export interface RoomInit {
  ws: WebSocket;
  sessionId: string;
  userId: string;
  tenantId: string;
}

interface CurrentTurn {
  id: number;
  abort: AbortController;
  sentences: string[];
  persisted: boolean;
  meta?: TurnMeta;
  t0: number;
  firstTokenAt?: number;
  firstSentenceAt?: number;
  firstAudioAt?: number;
  closing: boolean;
}

export class Room {
  private state: RoomState = "idle";
  private turnSeq = 0;
  private cur: CurrentTurn | null = null;
  private msgSeq = 0;
  private asr: AsrStream | null = null;
  private nudgeTimer?: NodeJS.Timeout;
  private nudges = 0;
  private tick?: NodeJS.Timeout;
  private ended = false;
  private studentSpeaking = false;
  private seenTurnIds = new Set<string>();
  private lastTurnAt = 0;
  private closeTimer?: NodeJS.Timeout;
  private clientLatencyPending: number | null = null;
  private avatar: AvatarSession | null = null;
  readonly ttsMode: "riva" | "browser" = getTts() ? "riva" : "browser";

  constructor(private init: RoomInit) {}

  // ------------------------------------------------------------ transport

  private send(obj: Record<string, unknown>): void {
    if (this.init.ws.readyState === this.init.ws.OPEN) this.init.ws.send(JSON.stringify(obj));
  }
  private sendBin(buf: Buffer): void {
    if (this.init.ws.readyState === this.init.ws.OPEN) this.init.ws.send(buf, { binary: true });
  }
  private setState(s: RoomState): void {
    if (this.state !== s) {
      this.state = s;
      this.send({ t: "state", state: s });
    }
  }

  async onMessage(data: RawData, isBinary: boolean): Promise<void> {
    if (this.ended) return;
    if (isBinary) {
      this.asr?.write(Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer));
      return;
    }
    let m: { t?: string; [k: string]: unknown };
    try {
      m = JSON.parse(String(data));
    } catch {
      return;
    }
    try {
      switch (m.t) {
        case "hello":
          return await this.onHello();
        case "turn":
          return await this.onTurn(String(m.text ?? ""), String(m.id ?? ""), typeof m.endedAtClientMs === "number" ? m.endedAtClientMs : undefined);
        case "barge_in":
          return await this.onBargeIn(Number(m.played ?? 0));
        case "playback_done":
          return this.onPlaybackDone(Number(m.turn ?? -1));
        case "speech":
          this.studentSpeaking = Boolean(m.active);
          if (this.studentSpeaking) this.clearNudge();
          return;
        case "metric":
          return await this.onMetric(Number(m.responseMs), Number(m.turn ?? -1));
        case "stt_start":
          return this.startAsr();
        case "stt_stop":
          this.asr?.end();
          this.asr = null;
          return;
        case "end":
          return await this.finish("student");
        case "ping":
          return this.send({ t: "pong", at: Date.now() });
      }
    } catch (e) {
      console.error("[aimock-room]", errMessage(e));
      this.send({ t: "error", code: "server_error", message: "Something went wrong on the server. Reconnecting may help." });
    }
  }

  // ------------------------------------------------------------ lifecycle

  private async load() {
    return AiMockSession.findById(this.init.sessionId);
  }

  private elapsedSec(s: NonNullable<Awaited<ReturnType<Room["load"]>>>): number {
    const started = s.rounds?.interview?.startedAt ? new Date(s.rounds.interview.startedAt).getTime() : Date.now();
    return Math.max(0, Math.round((Date.now() - started - (s.rounds?.interview?.pausedMs ?? 0)) / 1000));
  }

  private async onHello(): Promise<void> {
    let s = await this.load();
    if (!s || String(s.userId) !== this.init.userId) return this.fail("not_found", "Interview not found");
    const planned = s.rounds?.interview?.plannedSec ?? 900;
    let resumed = false;
    if (s.state === "INTERVIEW_LOBBY") {
      s = await transition(s, "INTERVIEW_LOBBY", "INTERVIEW_IN_PROGRESS", { "rounds.interview.startedAt": new Date(), "rounds.interview.phase": "introduction", "rounds.interview.latency": { turns: [] } });
    } else if (s.state === "INTERRUPTED" && s.resumeState === "INTERVIEW_IN_PROGRESS") {
      s = await transition(s, "INTERRUPTED", "INTERVIEW_IN_PROGRESS", {});
      resumed = true;
    } else if (s.state === "INTERVIEW_IN_PROGRESS") {
      resumed = true;
    } else {
      return this.fail("invalid_state", `The interview is ${s.state} and cannot be joined.`);
    }
    if (resumed && s.rounds?.interview?.disconnectedAt) {
      const gap = Date.now() - new Date(s.rounds.interview.disconnectedAt).getTime();
      await AiMockSession.updateOne({ _id: s._id }, { $inc: { "rounds.interview.pausedMs": Math.max(0, gap) }, $unset: { "rounds.interview.disconnectedAt": 1 } });
      s = (await this.load())!;
    }
    const last = await AiMockMessage.findOne({ sessionId: s._id }).sort({ seq: -1 }).lean();
    this.msgSeq = last?.seq ?? 0;
    const history = await AiMockMessage.find({ sessionId: s._id }).sort({ seq: 1 }).limit(HISTORY_LIMIT).lean();
    const persona = personaById(s.config.persona);
    this.send({
      t: "ready",
      resumed,
      persona: { id: persona.id, name: persona.name, title: persona.title },
      elapsedSec: this.elapsedSec(s),
      plannedSec: planned,
      speech: { ...speechStatus(), tts: this.ttsMode },
      transcript: history.map((m) => ({ role: m.role, text: m.text, interrupted: m.interrupted })),
    });
    await this.startAvatar(persona.id);
    this.tick = setInterval(() => void this.onTick().catch(() => undefined), 5000);
    if (!history.length) await this.runAiTurn("begin");
    else if (last?.role === "student") await this.runAiTurn();
    else await this.runAiTurn("resume");
  }

  /** Photoreal avatar (LiveAvatar). Optional: without it, or if it fails, the room keeps the 3D head and says so. */
  private async startAvatar(personaId: string): Promise<void> {
    if (this.avatar || !this.ttsIsRiva()) return;
    const st = avatarStatus(personaId);
    if (!st.configured) return;
    const avatar = new AvatarSession(personaId, {
      onSpeakStarted: () => this.send({ t: "avatar_speaking" }),
      onSpeakEnded: () => this.send({ t: "avatar_idle" }),
      onError: (message) => console.error("[aimock-avatar]", message),
    });
    try {
      const join = await avatar.start();
      this.avatar = avatar;
      this.send({ t: "avatar", url: join.livekitUrl, token: join.livekitToken });
    } catch (e) {
      console.error("[aimock-avatar]", errMessage(e));
      this.send({ t: "avatar_failed", message: "The photoreal interviewer could not start, so you are seeing the basic 3D interviewer instead. The interview itself is not affected." });
    }
  }

  private ttsIsRiva(): boolean {
    return this.ttsMode === "riva";
  }

  private fail(code: string, message: string): void {
    this.send({ t: "error", code, message, fatal: true });
    this.init.ws.close(4000, code);
  }

  async onClose(): Promise<void> {
    this.cleanup();
    if (this.ended) return;
    const s = await this.load();
    if (s?.state === "INTERVIEW_IN_PROGRESS") await AiMockSession.updateOne({ _id: s._id }, { $set: { "rounds.interview.disconnectedAt": new Date(), lastActiveAt: new Date() } });
  }

  private cleanup(): void {
    this.cur?.abort.abort();
    this.asr?.end();
    this.asr = null;
    void this.avatar?.stop();
    this.avatar = null;
    this.clearNudge();
    if (this.tick) clearInterval(this.tick);
    if (this.closeTimer) clearTimeout(this.closeTimer);
  }

  // ------------------------------------------------------------ the clock

  private async onTick(): Promise<void> {
    if (this.ended) return;
    const s = await this.load();
    if (!s || s.state !== "INTERVIEW_IN_PROGRESS") return;
    const el = this.elapsedSec(s);
    const planned = s.rounds?.interview?.plannedSec ?? 900;
    this.send({ t: "clock", elapsedSec: el, plannedSec: planned });
    if (el >= planned + TIME_UP_GRACE_SEC) return void (await this.finish("time"));
    if (el >= planned && !this.cur && !this.studentSpeaking && this.state !== "speaking" && Date.now() - this.lastTurnAt > 4000) {
      this.lastTurnAt = Date.now();
      await this.runAiTurn("timeUp");
    }
  }

  // ------------------------------------------------------------ student turns

  private async onTurn(textRaw: string, id: string, endedAtClientMs?: number): Promise<void> {
    const text = textRaw.replace(/\s+/g, " ").trim().slice(0, 3000);
    if (!text) return;
    if (id) {
      if (this.seenTurnIds.has(id)) return; // a replayed event must not create a second turn
      this.seenTurnIds.add(id);
    }
    void endedAtClientMs;
    this.clearNudge();
    this.nudges = 0;
    this.lastTurnAt = Date.now();
    if (this.cur) await this.interrupt(this.cur.sentences.length); // student spoke over a reply that was still in flight
    await this.saveMessage("student", text, {});
    await this.runAiTurn();
  }

  private async saveMessage(role: "interviewer" | "student", text: string, extra: { phase?: string; interrupted?: boolean; meta?: unknown }): Promise<void> {
    const seq = ++this.msgSeq;
    await AiMockMessage.create({ sessionId: this.init.sessionId, userId: this.init.userId, seq, role, text, phase: extra.phase, interrupted: extra.interrupted ?? false, meta: extra.meta });
  }

  private async onBargeIn(played: number): Promise<void> {
    if (!this.cur) return;
    await this.interrupt(played);
    this.setState("listening");
  }

  /** Cancels the reply in flight (model stream + speech synthesis) and keeps only what the student actually heard. */
  private async interrupt(playedSentences: number): Promise<void> {
    const t = this.cur;
    if (!t) return;
    t.abort.abort();
    this.avatar?.interrupt();
    this.send({ t: "cancel", turn: t.id });
    this.cur = null;
    if (!t.persisted) {
      t.persisted = true;
      const heard = t.sentences.slice(0, Math.max(0, Math.min(playedSentences, t.sentences.length)));
      if (heard.length) await this.saveMessage("interviewer", heard.join(" "), { interrupted: true, meta: { interruptedAfter: heard.length, planned: t.sentences.length } });
    }
  }

  private onPlaybackDone(turn: number): void {
    if (this.closeTimer) {
      clearTimeout(this.closeTimer);
      this.closeTimer = undefined;
    }
    if (turn !== this.turnSeq && turn !== -1) return;
    if (this.cur && !this.cur.persisted) return; // still generating
    const closing = this.cur?.closing ?? false;
    this.cur = null;
    if (closing) return void this.finish("interviewer");
    this.setState("listening");
    this.armNudge();
  }

  private armNudge(): void {
    this.clearNudge();
    if (this.nudges >= MAX_NUDGES) return;
    this.nudgeTimer = setTimeout(() => {
      if (this.ended || this.studentSpeaking || this.cur) return;
      this.nudges++;
      void this.runAiTurn("silence").catch(() => undefined);
    }, SILENCE_NUDGE_MS);
  }
  private clearNudge(): void {
    if (this.nudgeTimer) clearTimeout(this.nudgeTimer);
    this.nudgeTimer = undefined;
  }

  private async onMetric(responseMs: number, turn: number): Promise<void> {
    if (!Number.isFinite(responseMs) || responseMs < 0 || responseMs > 120_000) return;
    this.clientLatencyPending = responseMs;
    await AiMockSession.updateOne(
      { _id: this.init.sessionId },
      { $push: { "rounds.interview.latency.turns": { $each: [{ turn, clientMs: Math.round(responseMs) }], $slice: -80 } } },
    );
  }

  // ------------------------------------------------------------ the AI turn

  private async runAiTurn(cue?: CueName): Promise<void> {
    if (this.ended) return;
    const s = await this.load();
    if (!s || s.state !== "INTERVIEW_IN_PROGRESS") return;
    const ctx = s.context as InterviewContext;
    const persona = personaById(s.config.persona);
    const total = s.rounds?.interview?.plannedSec ?? 900;
    const elapsed = this.elapsedSec(s);

    const turn: CurrentTurn = { id: ++this.turnSeq, abort: new AbortController(), sentences: [], persisted: false, t0: Date.now(), closing: false };
    this.cur = turn;
    this.setState("thinking");

    try {
      await chargeLlm(s._id);
    } catch {
      this.cur = null;
      this.send({ t: "notice", message: "This interview has reached its AI usage allowance, so it will wrap up now." });
      return void (await this.finish("limit"));
    }

    const rows = await AiMockMessage.find({ sessionId: s._id }).sort({ seq: 1 }).lean();
    const recent = rows.length > HISTORY_LIMIT ? [...rows.slice(0, 2), ...rows.slice(-(HISTORY_LIMIT - 2))] : rows;
    const messages: Array<{ role: "user" | "assistant"; content: string }> = [];
    for (const r of recent) {
      const role = r.role === "interviewer" ? "assistant" : "user";
      const content = r.role === "interviewer" ? r.text : studentContent(r.text);
      const prev = messages[messages.length - 1];
      if (prev && prev.role === role) prev.content += `\n${content}`;
      else messages.push({ role, content });
    }
    if (cue || !messages.length || messages[messages.length - 1].role === "assistant") {
      const cueText = CUES[cue ?? (messages.length ? "resume" : "begin")];
      const prev = messages[messages.length - 1];
      if (prev && prev.role === "user") prev.content += `\n${cueText}`;
      else messages.push({ role: "user", content: cueText });
    }
    if (messages[0]?.role !== "user") messages.unshift({ role: "user", content: CUES.begin });

    const cov = (s.rounds?.interview?.coverage ?? []) as string[];
    const studentTurns = rows.filter((r) => r.role === "student").length;
    const difficulty = ((s.rounds?.interview?.difficulty as "easier" | "same" | "harder" | undefined) ?? "same");
    const system = interviewerSystem(persona, ctx, { elapsedSec: elapsed, totalSec: total, coverage: cov.slice(-12), difficulty, studentTurns });

    const stream = new TurnStream();
    const tts = getTts();
    const voice = PERSONA_VOICES[persona.id] ?? PERSONA_VOICES["senior-swe"];
    let sentenceIndex = 0;
    let speakChain: Promise<void> = Promise.resolve();
    const speak = (sentence: string) => {
      const idx = sentenceIndex++;
      turn.sentences.push(sentence);
      turn.firstSentenceAt ??= Date.now();
      this.send({ t: "ai_text", turn: turn.id, index: idx, text: sentence });
      if (!tts) return;
      const clean = speakable(sentence);
      if (!clean) return;
      speakChain = speakChain.then(async () => {
        if (turn.abort.signal.aborted) return;
        try {
          this.send({ t: "audio_begin", turn: turn.id, index: idx, sampleRate: tts.sampleRate });
          for await (const chunk of tts.synth(clean, voice, turn.abort.signal)) {
            if (turn.abort.signal.aborted) return;
            if (!turn.firstAudioAt) {
              turn.firstAudioAt = Date.now();
              this.setState("speaking");
            }
            this.sendBin(chunk);
            this.avatar?.speakTts(chunk, tts.sampleRate);
          }
          if (!turn.abort.signal.aborted) this.send({ t: "audio_end", turn: turn.id, index: idx });
        } catch (e) {
          if (!turn.abort.signal.aborted) {
            // Voice synthesis failed: say so, and let the browser read the remaining text instead of going silent.
            this.send({ t: "tts_failed", turn: turn.id, index: idx, message: "The interviewer's voice service failed; switching this sentence to your browser's voice." });
            console.error("[aimock-tts]", errMessage(e));
          }
        }
      });
    };

    try {
      for await (const delta of llmStream("interview_turn", { system, messages, maxTokens: 420, temperature: 0.6, signal: turn.abort.signal, timeoutMs: 45_000 })) {
        if (turn.abort.signal.aborted) return;
        turn.firstTokenAt ??= Date.now();
        for (const sent of stream.push(delta)) speak(sent);
      }
      if (turn.abort.signal.aborted) return;
      const { rest, meta } = stream.end();
      for (const sent of rest) speak(sent);
      await speakChain;
      if (turn.abort.signal.aborted) return;
      this.avatar?.speakEnd();
      const parsed = parseMeta(meta, phaseAt(elapsed, total));
      turn.meta = parsed;
      if (!turn.sentences.length) throw new Error("the model returned no spoken text");
      const spoken = turn.sentences.join(" ");
      const latency = { llmFirstTokenMs: turn.firstTokenAt ? turn.firstTokenAt - turn.t0 : null, firstSentenceMs: turn.firstSentenceAt ? turn.firstSentenceAt - turn.t0 : null, ttsFirstAudioMs: turn.firstAudioAt ? turn.firstAudioAt - turn.t0 : null, totalMs: Date.now() - turn.t0 };
      turn.persisted = true;
      await this.saveMessage("interviewer", spoken, { phase: parsed.phase, meta: { ...latency, quality: parsed.answerQuality, cue: cue ?? null } });
      await AiMockSession.updateOne(
        { _id: s._id },
        {
          $set: { "rounds.interview.phase": parsed.phase, "rounds.interview.difficulty": parsed.difficulty, lastActiveAt: new Date() },
          ...(parsed.covered.length ? { $addToSet: { "rounds.interview.coverage": { $each: parsed.covered } } } : {}),
          $push: { "rounds.interview.latency.turns": { $each: [{ turn: turn.id, serverMs: latency.ttsFirstAudioMs ?? latency.firstSentenceMs ?? latency.totalMs, llmFirstTokenMs: latency.llmFirstTokenMs }], $slice: -80 } },
        },
      );
      turn.closing = parsed.end;
      this.send({ t: "ai_done", turn: turn.id, text: spoken, tts: this.ttsMode, closing: turn.closing, latency });
      if (this.ttsMode === "browser") this.setState("speaking");
      else if (!turn.firstAudioAt) this.setState("listening");
      // If the browser never confirms playback, do not hang: wrap up or return to listening.
      if (turn.closing) this.closeTimer = setTimeout(() => void this.finish("interviewer"), 30_000);
    } catch (e) {
      if (turn.abort.signal.aborted) return;
      this.cur = null;
      const msg = errMessage(e);
      console.error("[aimock-turn]", msg);
      const code = (e as { code?: string })?.code;
      this.send({ t: "error", code: code ?? "ai_unavailable", message: code === "ai_not_configured" ? "The AI provider is not configured." : "The interviewer could not respond just now. You can repeat your answer; the interview is still open.", retryable: true });
      this.setState("listening");
    }
  }

  // ------------------------------------------------------------ speech recognition relay (Riva)

  private startAsr(): void {
    this.asr?.end();
    const asr = openAsr({
      onPartial: (text) => this.send({ t: "stt_partial", text }),
      onFinal: (text, confidence) => this.send({ t: "stt_final", text, confidence }),
      onError: (err) => {
        this.asr = null;
        this.send({ t: "stt_error", message: errMessage(err) });
      },
    });
    if (!asr) return this.send({ t: "stt_error", message: "Server speech recognition is not configured.", unavailable: true });
    this.asr = asr;
    this.send({ t: "stt_ready", provider: "riva" });
  }

  // ------------------------------------------------------------ ending

  async finish(reason: "student" | "time" | "interviewer" | "limit" | "disconnect"): Promise<void> {
    if (this.ended) return;
    this.ended = true;
    this.cleanup();
    const s = await this.load();
    if (s && s.state === "INTERVIEW_IN_PROGRESS") {
      const elapsed = this.elapsedSec(s);
      try {
        await transition(s, "INTERVIEW_IN_PROGRESS", "INTERVIEW_COMPLETED", { "rounds.interview.endedAt": new Date(), "rounds.interview.elapsedSec": elapsed, "rounds.interview.endReason": reason, "rounds.interview.provider": { llm: process.env.NVIDIA_MODEL_FAST || "default", tts: this.ttsMode, avatar: this.avatar ? "heygen liveavatar" : "three.js ARKit head", stt: "see client" } });
        await append(this.init.userId, "aimock.interview_ended", { sessionId: this.init.sessionId, reason });
        await startEvaluation(this.init.sessionId, this.init.tenantId);
      } catch (e) {
        console.error("[aimock-finish]", errMessage(e));
      }
    }
    this.send({ t: "ended", reason });
    setTimeout(() => this.init.ws.close(1000, "ended"), 600);
  }
}

/** Ends an interview from REST (the "End interview" fallback) with the same single, guarded transition. */
export async function endInterviewRest(sessionId: string, userId: string, tenantId: string): Promise<void> {
  const s = await AiMockSession.findOne({ _id: sessionId, userId });
  if (!s || s.state !== "INTERVIEW_IN_PROGRESS") return;
  const started = s.rounds?.interview?.startedAt ? new Date(s.rounds.interview.startedAt).getTime() : Date.now();
  const elapsed = Math.max(0, Math.round((Date.now() - started - (s.rounds?.interview?.pausedMs ?? 0)) / 1000));
  await transition(s, "INTERVIEW_IN_PROGRESS", "INTERVIEW_COMPLETED", { "rounds.interview.endedAt": new Date(), "rounds.interview.elapsedSec": elapsed, "rounds.interview.endReason": "student" });
  await startEvaluation(sessionId, tenantId);
}
