// script.json -> audio/<id>.mp3 + audio/<id>.words.json + audio/durations.json (ffprobe-measured). Cached by narration hash.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { loadScript, paths } from "./schema";

const env = { ...process.env, PYTHONPATH: path.join(paths.cache, "pydeps"), TEMP: path.join(paths.cache, "tmp"), TMP: path.join(paths.cache, "tmp") };
mkdirSync(paths.audio, { recursive: true });

const script = loadScript();
const hashFile = path.join(paths.audio, "hashes.json");
const hashes: Record<string, string> = existsSync(hashFile) ? JSON.parse(readFileSync(hashFile, "utf8")) : {};
const durations: Record<string, number> = {};

for (const s of script.scenes) {
  const mp3 = path.join(paths.audio, `${s.id}.mp3`);
  const sub = path.join(paths.audio, `${s.id}.vtt`);
  const voice = s.voice ?? script.voice, rate = s.rate ?? script.rate;
  const h = createHash("sha1").update(voice + rate + "|" + s.narration).digest("hex");
  if (hashes[s.id] !== h || !existsSync(mp3)) {
    console.log("tts", s.id);
    execFileSync("python", ["-m", "edge_tts", "--voice", voice, `--rate=${rate}`, "--text", s.narration, "--write-media", mp3, "--write-subtitles", sub], { env, stdio: "inherit" });
    hashes[s.id] = h;
  }
  const out = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mp3]).toString().trim();
  durations[s.id] = Number(out);
}
writeFileSync(hashFile, JSON.stringify(hashes, null, 2));
writeFileSync(path.join(paths.audio, "durations.json"), JSON.stringify(durations, null, 2));
const total = Object.values(durations).reduce((a, b) => a + b, 0);
console.log(durations, "total", total.toFixed(1), "s =", (total / 60).toFixed(2), "min");
