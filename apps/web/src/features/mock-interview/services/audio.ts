/**
 * Browser-side audio for the interview room: streaming PCM playback with an analyser (drives lip-sync), a voice
 * activity detector on the microphone, and two interchangeable speech-recognition engines.
 */

// ---------------------------------------------------------------- shared media from the lobby

interface Media { mic: MediaStream | null; cam: MediaStream | null; consent: { microphone: boolean; storeTranscript: boolean; camera: boolean; recordAudio?: boolean } | null }
const media: Media = { mic: null, cam: null, consent: null };
export const mediaStore = {
  get: () => media,
  set(m: Partial<Media>) {
    Object.assign(media, m);
  },
  stopAll() {
    for (const s of [media.mic, media.cam]) s?.getTracks().forEach((t) => t.stop());
    media.mic = null;
    media.cam = null;
  },
};

export const MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
};

// ---------------------------------------------------------------- PCM playback

export class PcmPlayer {
  readonly ctx: AudioContext;
  readonly analyser: AnalyserNode;
  private gain: GainNode;
  private nextTime = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private rate = 22050;
  private carry: number | null = null;
  private turnDone = false;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  /** sentences whose audio has fully played (used to record what the student actually heard) */
  playedSentences = 0;
  firstChunkAt = 0;
  onDrained: () => void = () => undefined;
  onFirstAudio: () => void = () => undefined;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.gain = ctx.createGain();
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.4;
    this.gain.connect(this.analyser);
    this.analyser.connect(ctx.destination);
  }

  setVolume(v: number) {
    this.gain.gain.value = Math.max(0, Math.min(1.5, v));
  }

  begin(sampleRate: number) {
    this.rate = sampleRate;
    this.carry = null;
    this.turnDone = false;
  }

  newTurn() {
    this.playedSentences = 0;
    this.firstChunkAt = 0;
    this.turnDone = false;
  }

  push(bytes: ArrayBuffer) {
    let u8 = new Uint8Array(bytes);
    if (this.carry !== null) {
      const m = new Uint8Array(u8.length + 1);
      m[0] = this.carry;
      m.set(u8, 1);
      u8 = m;
      this.carry = null;
    }
    if (u8.length % 2) {
      this.carry = u8[u8.length - 1];
      u8 = u8.subarray(0, u8.length - 1);
    }
    const n = u8.length / 2;
    if (!n) return;
    const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const buf = this.ctx.createBuffer(1, n, this.rate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < n; i++) ch[i] = view.getInt16(i * 2, true) / 32768;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.gain);
    const start = Math.max(this.ctx.currentTime + 0.03, this.nextTime);
    src.start(start);
    this.nextTime = start + buf.duration;
    if (!this.firstChunkAt) {
      this.firstChunkAt = performance.now();
      this.onFirstAudio();
    }
    this.sources.add(src);
    src.onended = () => {
      this.sources.delete(src);
      this.maybeDrained();
    };
  }

  /** A sentence's audio is complete: it counts as played once the clock reaches the end of what is scheduled. */
  sentenceEnded() {
    const ms = Math.max(0, (this.nextTime - this.ctx.currentTime) * 1000);
    const t = setTimeout(() => {
      this.playedSentences++;
      this.timers.delete(t);
    }, ms);
    this.timers.add(t);
  }

  markTurnDone() {
    this.turnDone = true;
    this.maybeDrained();
  }

  private maybeDrained() {
    if (this.turnDone && this.sources.size === 0) {
      this.turnDone = false;
      this.onDrained();
    }
  }

  get playing(): boolean {
    return this.sources.size > 0;
  }

  /** Stop everything immediately (barge-in, cancel, disconnect). */
  cancel() {
    for (const s of this.sources) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    this.sources.clear();
    this.timers.forEach(clearTimeout);
    this.timers.clear();
    this.nextTime = 0;
    this.carry = null;
    this.turnDone = false;
  }
}

// ---------------------------------------------------------------- voice activity detection

export interface VadOptions { onStart: () => void; onEnd: () => void; onLevel?: (rms: number) => void; isAiPlaying: () => boolean }

/** Energy-based VAD with an adaptive noise floor. Stricter while the interviewer is speaking, to ignore echo. */
export class MicVad {
  private analyser: AnalyserNode;
  private timer?: ReturnType<typeof setInterval>;
  private floor = 0.004;
  private above = 0;
  private below = 0;
  speaking = false;
  lastVoiceAt = 0;
  level = 0;
  muted = false;

  constructor(ctx: AudioContext, stream: MediaStream, private o: VadOptions) {
    const src = ctx.createMediaStreamSource(stream);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    src.connect(this.analyser);
  }

  start() {
    const buf = new Float32Array(this.analyser.fftSize);
    this.timer = setInterval(() => {
      this.analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = this.muted ? 0 : Math.sqrt(sum / buf.length);
      this.level = rms;
      this.o.onLevel?.(rms);
      const ai = this.o.isAiPlaying();
      const threshold = Math.max(0.012, this.floor * 3.2) * (ai ? 2.4 : 1);
      if (rms > threshold) {
        this.above += 30;
        this.below = 0;
        this.lastVoiceAt = performance.now();
      } else {
        this.below += 30;
        this.above = 0;
        if (!this.speaking) this.floor = this.floor * 0.97 + rms * 0.03; // learn the room's background level
      }
      const needOn = ai ? 480 : 120;
      if (!this.speaking && this.above >= needOn) {
        this.speaking = true;
        this.o.onStart();
      } else if (this.speaking && this.below >= 500) {
        this.speaking = false;
        this.o.onEnd();
      }
    }, 30);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
  }
}

// ---------------------------------------------------------------- speech recognition engines

export interface SttHandlers { onPartial(text: string): void; onFinal(text: string): void; onError(message: string, fatal: boolean): void }
export interface SttEngine { kind: "browser" | "riva" | "none"; start(): void; stop(): void; supported: boolean }

type SR = { continuous: boolean; interimResults: boolean; lang: string; onresult: ((e: SREvent) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null; start(): void; stop(): void; abort(): void };
interface SREvent { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }

export function browserSttSupported(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

/** The browser's own recogniser (Chrome, Edge, Safari). Audio goes to the browser vendor's speech service. */
export function createBrowserStt(h: SttHandlers): SttEngine {
  const w = window as unknown as Record<string, new () => SR>;
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!Ctor) return { kind: "none", supported: false, start() {}, stop() {} };
  let rec: SR | null = null;
  let want = false;
  const make = () => {
    const r = new Ctor();
    r.continuous = true;
    r.interimResults = true;
    r.lang = /^en/i.test(navigator.language) ? navigator.language : "en-US";
    r.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) h.onFinal(res[0].transcript.trim());
        else interim += res[0].transcript;
      }
      if (interim) h.onPartial(interim.trim());
    };
    r.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        want = false;
        h.onError("The browser blocked speech recognition.", true);
      } else h.onError(`Speech recognition error: ${e.error}`, false);
    };
    r.onend = () => {
      if (want) setTimeout(() => { try { r.start(); } catch { /* already running */ } }, 250); // Chrome ends sessions on silence
    };
    return r;
  };
  return {
    kind: "browser",
    supported: true,
    start() {
      want = true;
      rec ??= make();
      try {
        rec.start();
      } catch {
        /* already started */
      }
    },
    stop() {
      want = false;
      try {
        rec?.abort();
      } catch {
        /* not running */
      }
      rec = null;
    },
  };
}

const WORKLET = `
class Down extends AudioWorkletProcessor {
  constructor(){ super(); this.buf=[]; this.acc=0; this.ratio=sampleRate/16000; this.pos=0; this.out=[]; }
  process(inputs){
    const ch = inputs[0] && inputs[0][0];
    if(!ch) return true;
    for(let i=0;i<ch.length;i++){
      this.acc += ch[i]; this.pos++;
      if(this.pos >= this.ratio){ this.out.push(this.acc/this.pos); this.acc=0; this.pos-=this.ratio; }
    }
    if(this.out.length >= 1600){
      const pcm = new Int16Array(this.out.length);
      for(let i=0;i<pcm.length;i++){ const s=Math.max(-1,Math.min(1,this.out[i])); pcm[i]= s<0 ? s*32768 : s*32767; }
      this.out = [];
      this.port.postMessage(pcm.buffer, [pcm.buffer]);
    }
    return true;
  }
}
registerProcessor('down16', Down);
`;

/** Streams 16 kHz PCM16 mic audio to the server, which relays it to NVIDIA Riva and sends transcripts back. */
export async function createServerAudioTap(ctx: AudioContext, stream: MediaStream, send: (pcm: ArrayBuffer) => void): Promise<{ setActive(on: boolean): void; close(): void }> {
  const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
  await ctx.audioWorklet.addModule(url);
  URL.revokeObjectURL(url);
  const src = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, "down16");
  let active = false;
  node.port.onmessage = (e: MessageEvent<ArrayBuffer>) => {
    if (active) send(e.data);
  };
  const sink = ctx.createGain();
  sink.gain.value = 0;
  src.connect(node);
  node.connect(sink);
  sink.connect(ctx.destination);
  return {
    setActive: (on) => { active = on; },
    close: () => { active = false; try { src.disconnect(); node.disconnect(); } catch { /* closed */ } },
  };
}

// ---------------------------------------------------------------- end-of-turn

const CONTINUERS = /\b(and|so|because|but|like|um|uh|then|which|that|the|a|an|to|of|with|or|if|when|also|basically)$/i;

/** How long to wait after the last recognised words before treating the turn as finished. Longer when the sentence sounds unfinished. */
export function endpointDelay(text: string): number {
  const t = text.trim();
  const words = t.split(/\s+/).filter(Boolean).length;
  let d = 1150;
  if (CONTINUERS.test(t.replace(/[.,;:!?]+$/, ""))) d += 1100;
  if (words < 4) d += 700;
  if (/[.?!]$/.test(t) && words >= 4) d -= 350;
  return Math.max(700, Math.min(3500, d));
}
