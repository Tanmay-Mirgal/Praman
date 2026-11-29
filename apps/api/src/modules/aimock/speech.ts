import { config } from "../../config";
import { asrStub, rivaAsrConfigured, rivaTtsConfigured, ttsStub } from "./riva";

/**
 * Speech provider layer. Text-to-speech and speech recognition are separate, replaceable providers behind small
 * interfaces. Today: NVIDIA Riva (Magpie TTS, Parakeet ASR) over streaming gRPC. When Riva is not configured the
 * browser's own speech engines are used and the UI says so; nothing is silently faked.
 */

export interface TtsProvider {
  kind: "riva";
  sampleRate: number;
  /** Streams 16-bit little-endian mono PCM. Abort the signal to stop synthesis immediately. */
  synth(text: string, voice: string, signal?: AbortSignal): AsyncGenerator<Buffer>;
  voices: Record<string, string>;
}

/** Interviewer personas map to distinct Magpie voices (names come from the hosted model's own voice list). */
export const PERSONA_VOICES: Record<string, string> = {
  "senior-swe": "Magpie-Multilingual.EN-US.Jason",
  "eng-manager": "Magpie-Multilingual.EN-US.Aria",
  "tech-recruiter": "Magpie-Multilingual.EN-US.Ray",
  hr: "Magpie-Multilingual.EN-US.Mia.Calm",
  "ai-specialist": "Magpie-Multilingual.EN-US.Leo.Calm",
};

async function* rivaSynth(text: string, voice: string, signal?: AbortSignal): AsyncGenerator<Buffer> {
  const call = ttsStub().SynthesizeOnline(
    { text, language_code: config.aimock.riva.ttsLanguage, encoding: 1, sample_rate_hz: config.aimock.riva.ttsSampleRate, voice_name: voice },
    { deadline: Date.now() + 30_000 },
  );
  const queue: Buffer[] = [];
  let done = false;
  let error: Error | null = null;
  let wake: (() => void) | null = null;
  const poke = () => {
    wake?.();
    wake = null;
  };
  call.on("data", (d: { audio: Buffer }) => {
    if (d.audio?.length) queue.push(Buffer.from(d.audio));
    poke();
  });
  call.on("error", (e: Error) => {
    error = e;
    done = true;
    poke();
  });
  call.on("end", () => {
    done = true;
    poke();
  });
  const onAbort = () => {
    call.cancel();
    done = true;
    poke();
  };
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    for (;;) {
      if (signal?.aborted) return;
      const chunk = queue.shift();
      if (chunk) {
        // Keep samples aligned: PCM16 chunks must have an even byte length.
        yield chunk.length % 2 ? chunk.subarray(0, chunk.length - 1) : chunk;
        continue;
      }
      if (done) break;
      await new Promise<void>((r) => (wake = r));
    }
    if (error && !signal?.aborted && !/CANCELLED/.test((error as Error).message)) throw error;
  } finally {
    signal?.removeEventListener("abort", onAbort);
    call.cancel();
  }
}

export function getTts(): TtsProvider | null {
  if (!rivaTtsConfigured()) return null;
  return { kind: "riva", sampleRate: config.aimock.riva.ttsSampleRate, synth: rivaSynth, voices: PERSONA_VOICES };
}

// ---------------------------------------------------------------- speech recognition

export interface AsrHandlers {
  onPartial(text: string): void;
  onFinal(text: string, confidence: number): void;
  onError(err: Error): void;
}
export interface AsrStream {
  write(pcm16k: Buffer): void;
  end(): void;
}

/** One continuous streaming recognition session (16 kHz mono PCM16 in). Riva reports interim and final results. */
export function openAsr(h: AsrHandlers): AsrStream | null {
  if (!rivaAsrConfigured()) return null;
  const s = asrStub().StreamingRecognize({ deadline: Date.now() + 10 * 60_000 });
  let closed = false;
  s.on("data", (d: { results?: Array<{ is_final: boolean; alternatives?: Array<{ transcript: string; confidence: number }> }> }) => {
    for (const r of d.results ?? []) {
      const alt = r.alternatives?.[0];
      if (!alt?.transcript) continue;
      if (r.is_final) h.onFinal(alt.transcript.trim(), alt.confidence ?? 0);
      else h.onPartial(alt.transcript.trim());
    }
  });
  s.on("error", (e: Error) => {
    if (!closed) h.onError(e);
  });
  s.write({
    streaming_config: {
      config: { encoding: 1, sample_rate_hertz: config.aimock.riva.asrSampleRate, language_code: "en-US", max_alternatives: 1, enable_automatic_punctuation: true, audio_channel_count: 1 },
      interim_results: true,
    },
  });
  return {
    write: (pcm) => {
      if (!closed) s.write({ audio_content: pcm });
    },
    end: () => {
      if (closed) return;
      closed = true;
      try {
        s.end();
      } catch {
        /* already closed */
      }
    },
  };
}

export const speechStatus = () => ({
  tts: rivaTtsConfigured() ? ("riva" as const) : ("browser" as const),
  asr: rivaAsrConfigured() ? ("riva" as const) : ("browser" as const),
  ttsSampleRate: config.aimock.riva.ttsSampleRate,
  asrSampleRate: config.aimock.riva.asrSampleRate,
});
