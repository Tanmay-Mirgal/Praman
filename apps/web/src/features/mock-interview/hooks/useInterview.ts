"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { finishRecording, startRecording } from "../services/recordingUploader";
import { MIC_CONSTRAINTS, MicVad, PcmPlayer, browserSttSupported, createBrowserStt, createServerAudioTap, endpointDelay, mediaStore, type SttEngine } from "../services/audio";

export type RoomPhase = "connecting" | "live" | "reconnecting" | "ended" | "error";
export type Agent = "listening" | "thinking" | "speaking" | "waiting" | "reconnecting";

/** One transcript line. Both the captions and the chat panel render from this single list. */
export interface Line { id: number; role: "interviewer" | "student"; text: string; interrupted?: boolean; source?: "voice" | "chat" }
export interface InterviewStageInfo { stage: string; questionIndex: number; maxQuestions: number }
export interface InterviewOptions { sessionId: string; onEnded: () => void; gender?: "male" | "female" }

interface Ready {
  resumed: boolean;
  elapsedSec: number;
  plannedSec: number;
  speech: { tts: "riva" | "browser"; asr: "riva" | "browser"; ttsSampleRate: number };
  transcript: Array<Omit<Line, "id">>;
  stage?: string;
  questionIndex?: number;
  maxQuestions?: number;
}

const MAX_RETRIES = 8;
const MALE_VOICE_NAME = /\bmale\b|david|mark|daniel|guy|ravi|alex|james|george|google uk english male|fred|ryan|thomas|oliver|rishi/i;
const FEMALE_VOICE_NAME = /female|zira|samantha|aria|jenny|susan|heera|veena|karen|moira|tessa|fiona|victoria|hazel|libby|sonia|catherine|google us english|natasha|emma|michelle/i;
/** Preferred order for the female fallback voice: the clearest, most natural ones first. */
const FEMALE_VOICE_PREFERENCE = [/aria/i, /jenny/i, /samantha/i, /google us english/i, /zira/i, /sonia|libby|hazel|karen|moira|tessa|fiona/i];

/** Everything the interview room needs: connection, audio, speech recognition, turn-taking, barge-in, reconnection. */
export function useInterview(opts: InterviewOptions) {
  const { sessionId } = opts;
  const female = opts.gender === "female";
  const [phase, setPhase] = useState<RoomPhase>("connecting");
  const [agent, setAgent] = useState<Agent>("waiting");
  const [lines, setLines] = useState<Line[]>([]);
  const lineId = useRef(0);
  const [stage, setStage] = useState<InterviewStageInfo>({ stage: "IDLE", questionIndex: 0, maxQuestions: 0 });
  /** No microphone (denied, missing or not chosen): the interview runs on typed answers only. */
  const chatOnly = !mediaStore.get().mic;
  const [aiCaption, setAiCaption] = useState("");
  const [studentCaption, setStudentCaption] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [planned, setPlanned] = useState(0);
  const [micOn, setMicOnState] = useState(!chatOnly);
  const [sttKind, setSttKind] = useState<"riva" | "browser" | "none">("none");
  const [voiceKind, setVoiceKind] = useState<"riva" | "browser">("riva");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [level, setLevel] = useState(0);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [volume, setVolumeState] = useState(1);
  /** Photoreal interviewer (LiveAvatar over LiveKit). "off" = not configured on the server; "failed" = fell back to the 3D head. */
  const [avatar, setAvatar] = useState<{ status: "off" | "connecting" | "live" | "failed"; video: MediaStreamTrack | null }>({ status: "off", video: null });

  const r = useRef({
    ws: null as WebSocket | null,
    ctx: null as AudioContext | null,
    player: null as PcmPlayer | null,
    vad: null as MicVad | null,
    stt: null as SttEngine | null,
    tap: null as { setActive(on: boolean): void; close(): void } | null,
    speech: null as Ready["speech"] | null,
    serverState: "waiting" as string,
    vadSpeaking: false,
    utter: "",
    endpointTimer: undefined as ReturnType<typeof setTimeout> | undefined,
    anchor: 0,
    turn: -1,
    retries: 0,
    intentionalClose: false,
    aiTurnDone: true,
    browserQueue: [] as string[],
    browserSpeaking: false,
    micOn: !chatOnly,
    ended: false,
    tornDown: false,
    initialised: false,
    pendingTeardown: undefined as ReturnType<typeof setTimeout> | undefined,
    ttsFailedIdx: new Set<number>(),
    pendingSentences: new Map<number, string>(),
    barged: false,
    energy: 0,
    started: false,
    volume: 1,
    lk: null as { disconnect(): void } | null,
    avatarLive: false,
    avatarAudio: [] as HTMLMediaElement[],
    idleFallback: undefined as ReturnType<typeof setTimeout> | undefined,
  });
  /** Energy pulse used for lip-sync when the browser's own voice is in use (no audio stream to analyse). */
  const fallbackEnergy = useRef(0);

  // ------------------------------------------------------------ derived agent state
  const recompute = useCallback(() => {
    const s = r.current;
    let a: Agent = "waiting";
    if (s.ended) a = "waiting";
    else if (!s.ws || s.ws.readyState !== WebSocket.OPEN) a = "reconnecting";
    else if (s.serverState === "thinking") a = "thinking";
    else if (s.player?.playing || s.browserSpeaking || s.serverState === "speaking") a = "speaking";
    else if (s.vadSpeaking || s.utter) a = "listening";
    else a = "waiting";
    setAgent(a);
  }, []);

  const send = useCallback((o: Record<string, unknown>) => {
    const ws = r.current.ws;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(o));
  }, []);

  // ------------------------------------------------------------ browser voice (explicit fallback)
  const speakBrowser = useCallback(
    (text: string) => {
      if (typeof speechSynthesis === "undefined") return;
      const s = r.current;
      const u = new SpeechSynthesisUtterance(text);
      const voices = speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang));
      // The voice follows the persona's gender. Female: Aria / Jenny / Samantha / Google US English / Zira in that order.
      // Male: recognisably male names only; with none installed the default voice is used at a lower pitch.
      const want = voices.filter((v) => MALE_VOICE_NAME.test(v.name) && !FEMALE_VOICE_NAME.test(v.name));
      if (female) {
        const pref = FEMALE_VOICE_PREFERENCE.map((re) => voices.find((v) => re.test(v.name))).find(Boolean);
        u.voice = pref ?? voices.find((v) => FEMALE_VOICE_NAME.test(v.name)) ?? voices[0] ?? null;
        u.pitch = pref ? 1.02 : 1.25;
      } else {
        u.voice = want[0] ?? voices.find((v) => !FEMALE_VOICE_NAME.test(v.name)) ?? voices[0] ?? null;
        u.pitch = want[0] ? 0.92 : 0.8;
      }
      u.rate = 1.02;
      u.volume = Math.min(1, volume);
      u.onstart = () => {
        s.browserSpeaking = true;
        recompute();
      };
      u.onboundary = () => {
        fallbackEnergy.current = 1; // each word nudges the mouth; decays in the avatar loop
      };
      u.onend = () => {
        s.browserQueue.shift();
        if (!s.browserQueue.length) {
          s.browserSpeaking = false;
          if (s.aiTurnDone) {
            send({ t: "playback_done", turn: s.turn });
            recompute();
          }
        }
      };
      s.browserQueue.push(text);
      speechSynthesis.speak(u);
    },
    [recompute, send, volume, female],
  );

  // ------------------------------------------------------------ turns
  const stopAiAudio = useCallback(() => {
    const s = r.current;
    s.player?.cancel();
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    s.browserQueue = [];
    s.browserSpeaking = false;
  }, []);

  const sendTurn = useCallback(
    (text: string) => {
      const s = r.current;
      const t = text.replace(/\s+/g, " ").trim();
      if (!t) return;
      s.utter = "";
      s.barged = false;
      setStudentCaption("");
      s.anchor = s.vad?.lastVoiceAt && performance.now() - s.vad.lastVoiceAt < 6000 ? s.vad.lastVoiceAt : performance.now();
      s.serverState = "thinking";
      send({ t: "turn", id: crypto.randomUUID(), text: t });
      recompute();
    },
    [recompute, send],
  );

  /** A typed answer. Returns false when there is no connection, so the panel can say so instead of losing the text. */
  const sendChat = useCallback(
    (text: string): boolean => {
      const s = r.current;
      const t = text.replace(/\s+/g, " ").trim();
      if (!t) return false;
      if (!s.ws || s.ws.readyState !== WebSocket.OPEN) return false;
      stopAiAudio(); // typing over the interviewer stops it, like speaking over it does
      clearTimeout(s.endpointTimer);
      s.utter = "";
      s.barged = false;
      setStudentCaption("");
      s.serverState = "thinking";
      send({ t: "chat", id: crypto.randomUUID(), text: t });
      recompute();
      return true;
    },
    [recompute, send, stopAiAudio],
  );

  const scheduleEndpoint = useCallback(() => {
    const s = r.current;
    clearTimeout(s.endpointTimer);
    if (!s.utter) return;
    s.endpointTimer = setTimeout(() => sendTurn(s.utter), endpointDelay(s.utter));
  }, [sendTurn]);

  const aiIsTalking = () => Boolean(r.current.player?.playing || r.current.browserSpeaking || r.current.serverState === "speaking");

  const acceptBarge = useCallback(() => {
    const s = r.current;
    if (s.barged) return;
    s.barged = true;
    const played = s.player?.playedSentences ?? 0;
    stopAiAudio();
    s.serverState = "listening";
    send({ t: "barge_in", played });
    setAiCaption("");
    recompute();
  }, [recompute, send, stopAiAudio]);

  const onStt = useRef<{ partial: (t: string) => void; final: (t: string) => void }>({ partial: () => undefined, final: () => undefined });
  onStt.current.partial = (text) => {
    const s = r.current;
    if (!s.micOn) return;
    if (aiIsTalking() && !s.barged) {
      // Echo guard: an interruption needs real words AND sustained voice energy on the microphone.
      if (text.split(/\s+/).length >= 2 && s.vadSpeaking) acceptBarge();
      return;
    }
    clearTimeout(s.endpointTimer);
    setStudentCaption(`${s.utter} ${text}`.trim());
    recompute();
  };
  onStt.current.final = (text) => {
    const s = r.current;
    if (!s.micOn || !text) return;
    if (aiIsTalking() && !s.barged) return;
    s.utter = `${s.utter} ${text}`.trim();
    setStudentCaption(s.utter);
    scheduleEndpoint();
    recompute();
  };

  // ------------------------------------------------------------ server events
  const onJson = useCallback(
    (m: Record<string, unknown>) => {
      const s = r.current;
      switch (m.t) {
        case "ready": {
          const d = m as unknown as Ready;
          s.speech = d.speech;
          s.retries = 0;
          setVoiceKind(d.speech.tts);
          setPlanned(d.plannedSec);
          setElapsed(d.elapsedSec);
          setLines(d.transcript.map((l) => ({ ...l, id: ++lineId.current })));
          if (d.stage) setStage({ stage: d.stage, questionIndex: d.questionIndex ?? 0, maxQuestions: d.maxQuestions ?? 0 });
          setPhase("live");
          // Only if the student ticked the box in the lobby. The recorder and its upload live outside React (recordingUploader).
          if (mediaStore.get().consent?.recordAudio && s.ctx && s.player) startRecording(sessionId, s.ctx, { mic: mediaStore.get().mic, interviewer: s.player.analyser });
          void startSpeechInput(d.speech);
          break;
        }
        case "avatar": {
          setAvatar({ status: "connecting", video: null });
          void (async () => {
            try {
              const { Room, RoomEvent, Track } = await import("livekit-client");
              const room = new Room({ adaptiveStream: true });
              s.lk = room;
              room.on(RoomEvent.TrackSubscribed, (track) => {
                if (track.kind === Track.Kind.Video) {
                  s.avatarLive = true;
                  s.player?.setVolume(0); // the avatar's own audio is in sync with its lips
                  setAvatar({ status: "live", video: track.mediaStreamTrack });
                } else if (track.kind === Track.Kind.Audio) {
                  const el = track.attach();
                  el.volume = Math.min(1, s.volume);
                  document.body.appendChild(el);
                  s.avatarAudio.push(el);
                }
              });
              room.on(RoomEvent.Disconnected, () => {
                if (s.ended) return;
                s.avatarLive = false;
                s.player?.setVolume(s.volume);
                setAvatar({ status: "failed", video: null });
                setNotice("The photoreal interviewer's video dropped, so you are now seeing the basic 3D interviewer. The interview continues.");
              });
              await room.connect(String(m.url), String(m.token));
            } catch (e) {
              console.error("[avatar]", e);
              s.avatarLive = false;
              setAvatar({ status: "failed", video: null });
              setNotice("The photoreal interviewer could not connect, so you are seeing the basic 3D interviewer instead.");
            }
          })();
          break;
        }
        case "avatar_failed":
          setAvatar({ status: "failed", video: null });
          setNotice(String(m.message));
          break;
        case "avatar_idle":
          if (s.idleFallback) clearTimeout(s.idleFallback);
          if (s.avatarLive) {
            s.serverState = "listening";
            send({ t: "playback_done", turn: s.turn });
            recompute();
          }
          break;
        case "state":
          s.serverState = String(m.state);
          recompute();
          break;
        case "clock":
          setElapsed(Number(m.elapsedSec));
          setPlanned(Number(m.plannedSec));
          break;
        case "ai_text": {
          const idx = Number(m.index);
          s.turn = Number(m.turn);
          if (idx === 0) {
            s.aiTurnDone = false;
            s.barged = false;
            s.player?.newTurn();
            setAiCaption(String(m.text));
          } else setAiCaption((c) => `${c} ${String(m.text)}`);
          s.pendingSentences.set(idx, String(m.text));
          if (s.speech?.tts === "browser") speakBrowser(String(m.text));
          break;
        }
        case "audio_begin":
          s.player?.begin(Number(m.sampleRate));
          s.serverState = "speaking";
          break;
        case "audio_end":
          s.player?.sentenceEnded();
          break;
        case "tts_failed": {
          const idx = Number(m.index);
          setNotice(String(m.message));
          s.ttsFailedIdx.add(idx);
          const txt = s.pendingSentences.get(idx);
          if (txt) speakBrowser(txt);
          break;
        }
        case "student_msg":
          setLines((l) => [...l, { id: ++lineId.current, role: "student", text: String(m.text), source: m.source === "chat" ? "chat" : "voice" }]);
          break;
        case "stage":
          setStage({ stage: String(m.stage), questionIndex: Number(m.questionIndex), maxQuestions: Number(m.maxQuestions) });
          break;
        case "ai_done":
          setLines((l) => [...l, { id: ++lineId.current, role: "interviewer", text: String(m.text) }]);
          s.aiTurnDone = true;
          s.turn = Number(m.turn);
          if (s.speech?.tts === "riva" && !s.ttsFailedIdx.size) s.player?.markTurnDone();
          else if (!s.browserSpeaking && !s.player?.playing) {
            send({ t: "playback_done", turn: s.turn });
            s.serverState = "listening";
          }
          s.ttsFailedIdx.clear();
          recompute();
          break;
        case "cancel":
          stopAiAudio();
          recompute();
          break;
        case "stt_partial":
          onStt.current.partial(String(m.text));
          break;
        case "stt_final":
          onStt.current.final(String(m.text));
          break;
        case "stt_error":
          setNotice(m.unavailable ? "Server speech recognition is unavailable; using your browser's instead." : "Speech recognition hiccuped; restarting it.");
          if (m.unavailable) void switchToBrowserStt();
          else setTimeout(() => send({ t: "stt_start" }), 800);
          break;
        case "notice":
          setNotice(String(m.message));
          break;
        case "error":
          if (m.fatal) {
            setError(String(m.message));
            setPhase("error");
          } else setNotice(String(m.message));
          break;
        case "ended":
          if (s.ended) break; // the student already left through End; nothing more to do
          s.ended = true;
          setPhase("ended");
          cleanup();
          opts.onEnded();
          break;
      }
    },
    [recompute, send, speakBrowser, stopAiAudio],
  );

  // ------------------------------------------------------------ speech input
  const switchToBrowserStt = useCallback(async () => {
    const s = r.current;
    s.tap?.close();
    s.tap = null;
    if (!browserSttSupported()) {
      s.stt = null;
      setSttKind("none");
      return;
    }
    s.stt?.stop();
    s.stt = createBrowserStt({
      onPartial: (t) => onStt.current.partial(t),
      onFinal: (t) => onStt.current.final(t),
      onError: (m, fatal) => {
        setNotice(m);
        if (fatal) setSttKind("none");
      },
    });
    setSttKind("browser");
    if (s.micOn) s.stt.start();
  }, []);

  const startSpeechInput = useCallback(
    async (speech: Ready["speech"]) => {
      const s = r.current;
      if (s.started) {
        // reconnected: the server dropped its recogniser with the old socket
        if (s.tap) send({ t: "stt_start" });
        return;
      }
      s.started = true;
      const stream = mediaStore.get().mic;
      if (!stream || !s.ctx) return;
      s.vad = new MicVad(s.ctx, stream, {
        isAiPlaying: aiIsTalking,
        onLevel: (v) => setLevel(v),
        onStart: () => {
          s.vadSpeaking = true;
          clearTimeout(s.endpointTimer);
          send({ t: "speech", active: true });
          recompute();
        },
        onEnd: () => {
          s.vadSpeaking = false;
          send({ t: "speech", active: false });
          if (s.utter) scheduleEndpoint();
          recompute();
        },
      });
      s.vad.start();
      if (speech.asr === "riva") {
        try {
          s.tap = await createServerAudioTap(s.ctx, stream, (pcm) => s.ws?.readyState === WebSocket.OPEN && s.ws.send(pcm));
          s.tap.setActive(true);
          send({ t: "stt_start" });
          setSttKind("riva");
          return;
        } catch {
          setNotice("Could not start server speech recognition; using your browser's instead.");
        }
      }
      await switchToBrowserStt();
    },
    [recompute, scheduleEndpoint, send, switchToBrowserStt],
  );

  // ------------------------------------------------------------ connection
  const connect = useCallback(async () => {
    const s = r.current;
    if (s.ended || s.tornDown) return; // a reconnect timer that was already waiting when the student left must not reopen the room
    try {
      const consent = mediaStore.get().consent;
      if (!consent) throw new Error("Consent was not recorded. Go back to the lobby.");
      const t = await api<{ ticket: string; wsUrl: string }>(`/aimock/sessions/${sessionId}/interview/ticket`, { body: { consent } });
      if (s.ended || s.tornDown) return;
      const ws = new WebSocket(`${t.wsUrl}?ticket=${encodeURIComponent(t.ticket)}`);
      ws.binaryType = "arraybuffer";
      s.ws = ws;
      ws.onopen = () => ws.send(JSON.stringify({ t: "hello" }));
      ws.onmessage = (e) => {
        if (typeof e.data === "string") onJson(JSON.parse(e.data));
        else s.player?.push(e.data as ArrayBuffer);
      };
      ws.onclose = () => {
        if (s.intentionalClose || s.ended) return;
        stopAiAudio();
        s.serverState = "waiting";
        setPhase((p) => (p === "error" ? p : "reconnecting"));
        recompute();
        if (s.retries >= MAX_RETRIES) {
          setError("The connection could not be restored. Your interview is saved; you can rejoin from the lobby.");
          setPhase("error");
          return;
        }
        const wait = Math.min(8000, 800 * 2 ** s.retries++);
        setTimeout(() => void connect(), wait);
      };
      ws.onerror = () => ws.close();
    } catch (e) {
      const status = (e as { status?: number })?.status;
      if (status === 404 || status === 409 || status === 503) {
        setError((e as Error).message);
        setPhase("error");
        return;
      }
      if (s.retries >= MAX_RETRIES) {
        setError((e as Error).message);
        setPhase("error");
        return;
      }
      setPhase("reconnecting");
      setTimeout(() => void connect(), Math.min(8000, 800 * 2 ** s.retries++));
    }
  }, [sessionId]);

  /** Releases everything the room holds: audio, speech, microphone and camera, avatar, socket. Safe to call twice. */
  function cleanup() {
    const s = r.current;
    if (s.tornDown) return;
    s.tornDown = true;
    s.intentionalClose = true;
    void finishRecording(); // stops the recorder before the devices go; the upload continues after this room is gone
    clearTimeout(s.endpointTimer);
    s.vad?.stop();
    s.stt?.stop();
    s.tap?.close();
    stopAiAudio();
    clearTimeout(s.idleFallback);
    try {
      s.lk?.disconnect();
    } catch {
      /* closed */
    }
    for (const el of s.avatarAudio) el.remove();
    s.avatarAudio = [];
    try {
      s.ws?.close();
    } catch {
      /* closed */
    }
    mediaStore.stopAll();
    void s.ctx?.close().catch(() => undefined);
  }

  useEffect(() => {
    const s = r.current;
    // React (dev) mounts, unmounts and remounts an effect to check cleanup. A teardown scheduled by that fake unmount is
    // cancelled here, so the first connection, audio and devices are reused instead of being closed under the new mount.
    if (s.pendingTeardown) clearTimeout(s.pendingTeardown);
    s.pendingTeardown = undefined;
    if (!s.initialised) init(s);
    const tick = setInterval(() => {
      fallbackEnergy.current *= 0.9;
      setElapsed((e) => e + 1);
    }, 1000);
    return () => {
      clearInterval(tick);
      s.pendingTeardown = setTimeout(cleanup, 0);
    };
  }, []);

  function init(s: typeof r.current) {
    s.initialised = true;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    s.ctx = new AC();
    void s.ctx.resume();
    s.player = new PcmPlayer(s.ctx);
    setAnalyser(s.player.analyser);
    s.player.onDrained = () => {
      if (s.avatarLive) {
        // The silent local player finishes before the avatar's video does. Wait for the avatar's own "idle" event,
        // with a fallback so a lost event cannot freeze the interview.
        if (s.idleFallback) clearTimeout(s.idleFallback);
        s.idleFallback = setTimeout(() => {
          s.serverState = "listening";
          send({ t: "playback_done", turn: s.turn });
          recompute();
        }, 7000);
        return;
      }
      s.serverState = "listening";
      send({ t: "playback_done", turn: s.turn });
      recompute();
    };
    s.player.onFirstAudio = () => {
      const ms = Math.round(performance.now() - s.anchor);
      if (s.anchor && ms > 0 && ms < 60_000) {
        setLatencyMs(ms);
        send({ t: "metric", responseMs: ms, turn: s.turn });
      }
      s.anchor = 0;
      recompute();
    };
    void connect();
  }

  // ------------------------------------------------------------ controls
  const setMicOn = useCallback(
    (on: boolean) => {
      const s = r.current;
      s.micOn = on;
      setMicOnState(on);
      mediaStore.get().mic?.getAudioTracks().forEach((t) => (t.enabled = on));
      if (s.vad) s.vad.muted = !on;
      s.tap?.setActive(on);
      if (on) s.stt?.start();
      else {
        s.stt?.stop();
        clearTimeout(s.endpointTimer);
        if (s.utter) sendTurn(s.utter);
      }
    },
    [sendTurn],
  );

  const setVolume = useCallback((v: number) => {
    setVolumeState(v);
    if (!r.current.avatarLive) r.current.player?.setVolume(v);
    r.current.volume = v;
    for (const el of r.current.avatarAudio) el.volume = Math.min(1, v);
  }, []);

  /**
   * End: devices and audio are released and the student is on the report before anything is awaited. The server is told
   * twice (socket and REST, both idempotent) and neither can hold the student in the room.
   */
  const end = useCallback(() => {
    const s = r.current;
    if (s.ended) return;
    s.ended = true;
    try {
      sessionStorage.setItem(`aimock:ending:${sessionId}`, "1"); // lets the report page finish the job if both end messages were lost
    } catch {
      /* storage can be blocked: the end messages below still go out */
    }
    send({ t: "end" });
    void api(`/aimock/sessions/${sessionId}/interview/end`, { body: {} }).catch(() => undefined);
    setPhase("ended");
    cleanup();
    opts.onEnded();
  }, [send, sessionId]);

  const retryNow = useCallback(() => {
    const s = r.current;
    s.retries = 0;
    s.intentionalClose = false;
    setError(null);
    setPhase("connecting");
    void connect();
  }, [connect]);

  return {
    phase, agent, lines, aiCaption, studentCaption, elapsed, planned, micOn, setMicOn, sttKind, voiceKind, notice, setNotice, error,
    latencyMs, level, analyser, fallbackEnergy, volume, setVolume, avatar, end, teardown: cleanup, sendChat, chatOnly, stage, retryNow,
  };
}

export { MIC_CONSTRAINTS };
