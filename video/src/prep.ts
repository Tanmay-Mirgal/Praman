// Builds public/manifest.json (+ copies audio and raw clips into public/) for Remotion.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { loadScript, paths } from "./schema";

const FPS = 30;
const TAIL = 0.15; // seconds of breathing room after each narration
const pub = path.join(paths.root, "public");
mkdirSync(pub, { recursive: true });
const durations: Record<string, number> = JSON.parse(readFileSync(path.join(paths.audio, "durations.json"), "utf8"));
const zoomsFile = path.join(paths.root, "zooms.json");
const zooms: Record<string, unknown[]> = existsSync(zoomsFile) ? JSON.parse(readFileSync(zoomsFile, "utf8")) : {};

const ts = (t: string) => {
  const [h, m, rest] = t.split(":");
  const [s, ms] = rest.split(",");
  return Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(ms) / 1000;
};
/** VTT sentence cues -> caption pages of at most ~11 words, times spread proportionally by word count. */
function pagesFor(id: string, audioSec: number) {
  const raw = readFileSync(path.join(paths.audio, `${id}.vtt`), "utf8").replace(/\r/g, "").split(/\n\n+/);
  const pages: { text: string; from: number; to: number }[] = [];
  for (const block of raw) {
    const lines = block.trim().split("\n");
    const i = lines.findIndex((l) => l.includes("-->"));
    if (i < 0) continue;
    const [a, b] = lines[i].split("-->").map((x) => ts(x.trim()));
    const words = lines.slice(i + 1).join(" ").trim().split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    const n = Math.max(1, Math.ceil(words.length / 11));
    const per = Math.ceil(words.length / n);
    for (let k = 0; k < n; k++) {
      const w = words.slice(k * per, (k + 1) * per);
      if (!w.length) continue;
      pages.push({ text: w.join(" "), from: a + ((b - a) * (k * per)) / words.length, to: a + ((b - a) * Math.min(words.length, (k + 1) * per)) / words.length });
    }
  }
  const last = pages[pages.length - 1];
  if (last) last.to = Math.min(audioSec, Math.max(last.to, audioSec - 0.05));
  return pages;
}

const script = loadScript();
const scenes = script.scenes.map((s) => {
  const audio = durations[s.id];
  copyFileSync(path.join(paths.audio, `${s.id}.mp3`), path.join(pub, `${s.id}.mp3`));
  let videoSec = 0;
  if (s.kind === "browser") {
    const src = path.join(paths.raw, `${s.id}.mp4`);
    if (!existsSync(src)) throw new Error(`missing recording ${src}`);
    // Re-encode with a keyframe every second and clean timestamps: Remotion's compositor can fail to seek inside long static clips otherwise.
    execFileSync("ffmpeg", ["-y", "-v", "error", "-i", src, "-r", "30", "-c:v", "libx264", "-preset", "veryfast", "-crf", "14", "-g", "30", "-keyint_min", "30", "-sc_threshold", "0", "-bf", "0",  "-pix_fmt", "yuv420p", "-an", "-movflags", "+faststart", path.join(pub, `${s.id}.mp4`)]);
    videoSec = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", src]).toString());
  }
  const frames = Math.ceil(Math.max(audio + TAIL, s.minSec ?? 0) * FPS);
  const rate = s.kind === "browser" ? Math.min(2, Math.max(1, videoSec / (frames / FPS))) : 1;
  // zooms.json times are CLIP seconds (read off the recording); convert to scene seconds via the playback rate.
  const zs = ((zooms[s.id] ?? []) as { atSec: number; durSec: number }[]).map((z) => ({ ...z, atSec: z.atSec / rate, durSec: z.durSec / rate }));
  return {
    id: s.id, kind: s.kind, cards: s.cards ?? [], lowerThird: s.lowerThird ?? null, audioSec: audio, videoSec, rate, speaker: s.speaker ?? null,
    frames, pages: pagesFor(s.id, audio), zooms: zs,
  };
});
const total = scenes.reduce((t, s) => t + s.frames, 0);
writeFileSync(path.join(pub, "manifest.json"), JSON.stringify({ fps: FPS, totalFrames: total, scenes }, null, 1));
console.log("scenes", scenes.length, "total", (total / FPS).toFixed(1), "s =", (total / FPS / 60).toFixed(2), "min");
