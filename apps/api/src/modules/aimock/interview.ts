import type { WebSocket, RawData } from "ws";
import { endAllowed, FORCE_END_GRACE_SEC, initialMachine, maxQuestionsFor, personaById, phaseAt, reduce, type Directive, type InterviewMachine, type MachineEvent, type MachineLimits } from "@praman/shared";
import { AiMockMessage, AiMockSession } from "../../db/models";
import { append } from "../audit/audit";
import { type InterviewContext } from "./context";
import { CUES, evaluateAnswer, interviewerSystem, parseMeta, speakable, studentContent, TurnStream, type CueName, type TurnMeta } from "./interviewer";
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

const SILENCE_NUDGE_MS = 28_000;
const MAX_NUDGES = 2;
const HISTORY_LIMIT = 44;

/** Live rooms by session, so ending over REST can close the socket of the room that is open. */
const rooms = new Map<string, Room>();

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
  private answerSeq = 0; // counts student answers: a reply is dropped when a newer answer arrived while it was being prepared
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
  private machine: InterviewMachine = initialMachine();
  private limits: MachineLimits = { plannedSec: 900, maxQuestions: maxQuestionsFor(900) };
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
          return await this.onTurn(String(m.text ?? ""), String(m.id ?? ""), "voice");
        case "chat":
          return await this.onTurn(String(m.text ?? ""), String(m.id ?? ""), "chat");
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
    this.limits = { plannedSec: planned, maxQuestions: maxQuestionsFor(planned) };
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
    // A session saved before the state machine existed has no machine: rebuild a sensible one from the transcript.
    this.machine = (s.rounds?.interview?.machine as InterviewMachine | undefined) ?? seedMachine(history.length, last?.role, history.filter((m) => m.role === "student").length);
    const persona = personaById(s.config.persona);
    rooms.set(this.init.sessionId, this);
    this.send({
      t: "ready",
      resumed,
      persona: { id: persona.id, name: persona.name, title: persona.title },
      elapsedSec: this.elapsedSec(s),
      plannedSec: planned,
      maxQuestions: this.limits.maxQuestions,
      stage: this.machine.stage,
      questionIndex: this.machine.questionIndex,
      speech: { ...speechStatus(), tts: this.ttsMode },
      transcript: history.map((m) => ({ role: m.role, text: m.text, interrupted: m.interrupted, source: m.source ?? "voice" })),
    });
    await this.startAvatar(persona.id);
    this.tick = setInterval(() => void this.onTick().catch(() => undefined), 5000);
    // The student's last words were saved but never answered (the connection dropped in between): answer them first.
    if (last?.role === "student" && this.machine.stage === "LISTENING_OR_TYPING") await this.dispatch({ type: "STUDENT_ANSWERED" });
    const directive = await this.dispatch({ type: "JOINED" });
    if (this.machine.stage === "EVALUATING_ANSWER") return void (await this.respond());
    if (directive !== "none") await this.runAiTurn(directive);
  }

  /** Applies one event to the state machine, saves the result and tells the client when the stage changed. */
  private async dispatch(e: MachineEvent): Promise<Directive> {
    const before = this.machine;
    const r = reduce(before, e, this.limits);
    this.machine = r.machine;
    if (JSON.stringify(before) !== JSON.stringify(r.machine)) {
      await AiMockSession.updateOne({ _id: this.init.sessionId }, { $set: { "rounds.interview.machine": r.machine } });
      this.send({ t: "stage", stage: r.machine.stage, questionIndex: r.machine.questionIndex, maxQuestions: this.limits.maxQuestions });
    }
    return r.directive;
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
    if (rooms.get(this.init.sessionId) === this) rooms.delete(this.init.sessionId);
  }

  // ------------------------------------------------------------ the clock

  private async onTick(): Promise<void> {
    if (this.ended) return;
    const s = await this.load();
    if (!s || s.state !== "INTERVIEW_IN_PROGRESS") return;
    const el = this.elapsedSec(s);
    const planned = s.rounds?.interview?.plannedSec ?? 900;
    this.send({ t: "clock", elapsedSec: el, plannedSec: planned });
    // Past the grace period the interview closes whatever is happening; before it, wait for a quiet moment.
    const hard = el >= planned + FORCE_END_GRACE_SEC;
    const busy = Boolean(this.cur) || this.studentSpeaking || this.state === "speaking" || Date.now() - this.lastTurnAt < 4000;
    if (busy && !hard) return;
    const directive = await this.dispatch({ type: "TICK", elapsedSec: el });
    if (this.machine.stage === "COMPLETED") return void (await this.finish("time"));
    if (directive === "wrap_up") {
      this.lastTurnAt = Date.now();
      await this.runAiTurn("wrap_up");
    }
  }

  // ------------------------------------------------------------ student turns

  private async onTurn(textRaw: string, id: string, source: "voice" | "chat"): Promise<void> {
    const text = textRaw.replace(/\s+/g, " ").trim().slice(0, 3000);
    if (!text || this.ended) return;
    if (id) {
      if (this.seenTurnIds.has(id)) return; // a replayed event must not create a second turn
      this.seenTurnIds.add(id);
    }
    this.clearNudge();
    this.nudges = 0;
    this.lastTurnAt = Date.now();
    // Answers can arrive faster than the database answers: only the newest one gets to reply, and it sees all the earlier ones.
    const mine = ++this.answerSeq;
    if (this.cur) await this.interrupt(this.cur.sentences.length); // the student spoke or typed over a reply that was still in flight
    await this.saveMessage("student", text, { source });
    if (mine !== this.answerSeq) return;
    if (this.machine.stage === "COMPLETED") return void (await this.finish("interviewer"));
    // During the goodbye the student may still say something: answer it briefly and say goodbye again.
    if (this.machine.stage === "WRAPPING_UP") return void (await this.runAiTurn("wrap_up"));
    await this.dispatch({ type: "STUDENT_ANSWERED" });
    if (mine !== this.answerSeq) return;
    await this.respond(mine);
  }

  /** EVALUATING_ANSWER: sort the latest answer, let the state machine choose what comes next, then have the interviewer say it. */
  private async respond(mine = this.answerSeq): Promise<void> {
    const s = await this.load();
    if (!s || s.state !== "INTERVIEW_IN_PROGRESS" || mine !== this.answerSeq) return;
    const turn: CurrentTurn = { id: ++this.turnSeq, abort: new AbortController(), sentences: [], persisted: false, t0: Date.now(), closing: false };
    this.cur = turn;
    this.setState("thinking");
    const rows = await AiMockMessage.find({ sessionId: s._id }).sort({ seq: -1 }).limit(12).lean();
    const question = rows.find((r) => r.role === "interviewer")?.text ?? "";
    const answer = rows.slice(0, rows.findIndex((r) => r.role === "interviewer") < 0 ? rows.length : rows.findIndex((r) => r.role === "interviewer")).reverse().map((r) => r.text).join(" ");
    const quality = await evaluateAnswer(s, question, answer, turn.abort.signal);
    if (turn.abort.signal.aborted || mine !== this.answerSeq) return;
    const directive = await this.dispatch({ type: "EVALUATED", quality, elapsedSec: this.elapsedSec(s) });
    if (directive === "none") {
      if (this.cur === turn) this.cur = null;
      return void this.setState("listening");
    }
    await this.runAiTurn(directive, turn);
  }

  private async saveMessage(role: "interviewer" | "student", text: string, extra: { phase?: string; interrupted?: boolean; meta?: unknown; source?: "voice" | "chat" }): Promise<void> {
    const seq = ++this.msgSeq;
    await AiMockMessage.create({ sessionId: this.init.sessionId, userId: this.init.userId, seq, role, text, phase: extra.phase, interrupted: extra.interrupted ?? false, source: extra.source ?? "voice", meta: extra.meta });
    // Both transcript views (captions and the chat panel) are fed from this one event, so they can never disagree.
    if (role === "student") this.send({ t: "student_msg", seq, text, source: extra.source ?? "voice" });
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
    await this.dispatch({ type: "INTERRUPTED" });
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
      if (this.ended || this.studentSpeaking || this.cur || this.machine.stage !== "LISTENING_OR_TYPING") return;
      this.nudges++;
      void (async () => {
        const directive = await this.dispatch({ type: "NUDGED" });
        if (directive === "nudge") await this.runAiTurn("nudge");
      })().catch(() => undefined);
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

  private async runAiTurn(directive: CueName, existing?: CurrentTurn): Promise<void> {
    if (this.ended) return;
    const s = await this.load();
    if (!s || s.state !== "INTERVIEW_IN_PROGRESS") return;
    if (!existing && this.cur) return; // another reply (for instance the goodbye) is already in flight: never speak twice at once
    const ctx = s.context as InterviewContext;
    const persona = personaById(s.config.persona);
    const total = s.rounds?.interview?.plannedSec ?? 900;
    const elapsed = this.elapsedSec(s);

    const turn: CurrentTurn = existing ?? { id: ++this.turnSeq, abort: new AbortController(), sentences: [], persisted: false, t0: Date.now(), closing: false };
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
    const cueText = CUES[directive];
    const prev = messages[messages.length - 1];
    if (prev && prev.role === "user") prev.content += `\n${cueText}`;
    else messages.push({ role: "user", content: cueText });
    if (messages[0]?.role !== "user") messages.unshift({ role: "user", content: "[Cue from the interview system, not the student: the interview is in progress.]" });

    const cov = (s.rounds?.interview?.coverage ?? []) as string[];
    const studentTurns = rows.filter((r) => r.role === "student").length;
    const difficulty = ((s.rounds?.interview?.difficulty as "easier" | "same" | "harder" | undefined) ?? "same");
    const system = interviewerSystem(persona, ctx, { elapsedSec: elapsed, totalSec: total, coverage: cov.slice(-12), difficulty, studentTurns, questionIndex: this.machine.questionIndex, maxQuestions: this.limits.maxQuestions });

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
      await this.saveMessage("interviewer", spoken, { phase: parsed.phase, meta: { ...latency, cue: directive } });
      await AiMockSession.updateOne(
        { _id: s._id },
        {
          $set: { "rounds.interview.phase": parsed.phase, "rounds.interview.difficulty": parsed.difficulty, lastActiveAt: new Date() },
          ...(parsed.covered.length ? { $addToSet: { "rounds.interview.coverage": { $each: parsed.covered } } } : {}),
          $push: { "rounds.interview.latency.turns": { $each: [{ turn: turn.id, serverMs: latency.ttsFirstAudioMs ?? latency.firstSentenceMs ?? latency.totalMs, llmFirstTokenMs: latency.llmFirstTokenMs }], $slice: -80 } },
        },
      );
      // Only the machine can end the interview: the goodbye is the one turn spoken while it is WRAPPING_UP, whatever the model's meta says.
      const wasWrapping = endAllowed(this.machine);
      await this.dispatch({ type: "AI_SPOKE" });
      turn.closing = wasWrapping;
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
      await this.dispatch({ type: "INTERRUPTED" }); // hand the floor back so the student can try again
      // A goodbye that failed has nothing left to retry: close the interview instead of waiting for the clock.
      if (endAllowed(this.machine)) return void (await this.finish("interviewer"));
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
    await this.dispatch({ type: "STUDENT_ENDED" }).catch(() => undefined); // whatever ended it, the conversation is over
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
  const live = rooms.get(sessionId);
  if (live) return live.finish("student"); // the open room closes its socket and does the one guarded transition
  const s = await AiMockSession.findOne({ _id: sessionId, userId });
  if (!s || s.state !== "INTERVIEW_IN_PROGRESS") return;
  const started = s.rounds?.interview?.startedAt ? new Date(s.rounds.interview.startedAt).getTime() : Date.now();
  const elapsed = Math.max(0, Math.round((Date.now() - started - (s.rounds?.interview?.pausedMs ?? 0)) / 1000));
  await transition(s, "INTERVIEW_IN_PROGRESS", "INTERVIEW_COMPLETED", { "rounds.interview.endedAt": new Date(), "rounds.interview.elapsedSec": elapsed, "rounds.interview.endReason": "student" });
  await startEvaluation(sessionId, tenantId);
}

/** A machine for a session saved before the state machine existed, from what its transcript shows. */
function seedMachine(messages: number, lastRole: string | undefined, studentAnswers: number): InterviewMachine {
  if (!messages) return initialMachine();
  return { ...initialMachine(), stage: lastRole === "student" ? "EVALUATING_ANSWER" : "LISTENING_OR_TYPING", questionIndex: Math.max(1, studentAnswers) };
}
