import React from "react";
import { AbsoluteFill, Audio, interpolate, OffthreadVideo, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { C, H, W, mono, sans } from "./theme";
import { Backdrop, IntroCard, Logo, OutroCard, ProblemCard, SolutionCard } from "./cards";
import { SmartZoomClip, type ZoomKey } from "./SmartZoomClip";

export interface Page { text: string; from: number; to: number }
export type Zoom = ZoomKey;
export interface SceneM {
  id: string; kind: "card" | "browser"; cards: string[]; lowerThird: { title: string; label: string } | null;
  audioSec: number; videoSec: number; rate: number; speaker: string | null; frames: number; pages: Page[]; zooms: Zoom[];
}
export interface Manifest { fps: number; totalFrames: number; scenes: SceneM[] }

/** Fade in/out at scene edges. */
const useEdgeFade = (frames: number) => {
  const f = useCurrentFrame();
  return interpolate(f, [0, 7, frames - 7, frames], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
};

const CardScene: React.FC<{ s: SceneM }> = ({ s }) => {
  const fade = useEdgeFade(s.frames);
  return (
    <AbsoluteFill style={{ opacity: fade }}>
      <Backdrop />
      {s.id === "s02" && <div style={{ position: "absolute", left: 96, top: 80 }}><Logo size={40} /></div>}
      {s.id === "s01" && <IntroCard lines={s.cards} frames={s.frames} />}
      {s.id === "s02" && <ProblemCard frames={s.frames} />}
      {s.id === "s03" && <SolutionCard frames={s.frames} />}
      {s.id === "s20" && <OutroCard frames={s.frames} />}
      <Captions s={s} />
      <Audio src={staticFile(`${s.id}.mp3`)} endAt={Math.ceil(s.audioSec * 30)} />
    </AbsoluteFill>
  );
};

const Captions: React.FC<{ s: SceneM }> = ({ s }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = f / fps;
  const p = s.pages.find((x) => t >= x.from && t < x.to + 0.02);
  if (!p) return null;
  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 64, display: "flex", justifyContent: "center" }}>
      <div style={{ maxWidth: 1500, padding: "16px 30px", borderRadius: 16, background: "rgba(8,9,14,0.82)", border: `1px solid ${C.line}`, fontFamily: sans, fontWeight: 600, fontSize: 38, lineHeight: 1.25, color: C.text, textAlign: "center", boxShadow: "0 12px 40px rgba(0,0,0,0.45)" }}>{p.text}</div>
    </div>
  );
};

const LowerThird: React.FC<{ s: SceneM }> = ({ s }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (!s.lowerThird) return null;
  const enter = spring({ frame: f - 14, fps, config: { damping: 20, stiffness: 140 } });
  const exit = interpolate(f, [14 + 4 * fps, 14 + 4 * fps + 12], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const o = Math.min(enter, exit);
  return (
    <div style={{ position: "absolute", left: 90, bottom: 196, opacity: o, transform: `translateX(${(1 - enter) * -60}px)` }}>
      <div style={{ display: "flex", alignItems: "stretch", borderRadius: 14, overflow: "hidden", boxShadow: "0 14px 44px rgba(0,0,0,0.5)", border: `1px solid ${C.line}` }}>
        <div style={{ width: 8, background: C.accent }} />
        <div style={{ padding: "14px 26px 16px", background: "rgba(10,11,16,0.92)" }}>
          <div style={{ fontFamily: mono, fontSize: 20, letterSpacing: 3, color: C.accent2 }}>{s.lowerThird.label}</div>
          <div style={{ fontFamily: sans, fontWeight: 700, fontSize: 40, color: C.text, marginTop: 4, letterSpacing: -0.5 }}>{s.lowerThird.title}</div>
        </div>
      </div>
    </div>
  );
};

const BrowserScene: React.FC<{ s: SceneM }> = ({ s }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const fade = useEdgeFade(s.frames);
  const rate = s.rate || Math.min(2, Math.max(1, s.videoSec / (s.frames / fps)));
  const frameW = W * 0.935, frameH = H * 0.935;
  return (
    <AbsoluteFill style={{ opacity: fade }}>
      <Backdrop />
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
        <div style={{ width: frameW, height: frameH, borderRadius: 22, overflow: "hidden", position: "relative", boxShadow: "0 40px 120px rgba(0,0,0,0.65), 0 0 0 1px rgba(255,255,255,0.10)", background: "#000" }}>
          <SmartZoomClip src={staticFile(`${s.id}.mp4`)} playbackRate={rate} keys={s.zooms} />
        </div>
      </AbsoluteFill>
      {s.speaker && <LiveTag />}
      <LowerThird s={s} />
      <Captions s={s} />
      <Audio src={staticFile(`${s.id}.mp3`)} endAt={Math.ceil(s.audioSec * fps)} />
    </AbsoluteFill>
  );
};

const Progress: React.FC<{ total: number }> = ({ total }) => {
  const f = useCurrentFrame();
  return <div style={{ position: "absolute", left: 0, top: 0, height: 5, width: `${(f / total) * 100}%`, background: `linear-gradient(90deg, ${C.accent}, ${C.good})` }} />;
};

const LiveTag: React.FC = () => {
  const f = useCurrentFrame();
  const pulse = 0.55 + 0.45 * Math.sin(f / 5);
  return (
    <div style={{ position: "absolute", right: 96, top: 76, display: "flex", alignItems: "center", gap: 12, padding: "10px 20px", borderRadius: 999, background: "rgba(10,11,16,0.85)", border: `1px solid ${C.line}`, fontFamily: mono, fontSize: 22, letterSpacing: 3, color: C.text }}>
      <span style={{ width: 12, height: 12, borderRadius: 99, background: C.good, opacity: pulse, boxShadow: `0 0 14px ${C.good}` }} />AI VOICE · LIVE
    </div>
  );
};

const MUSIC_DB = -24, DUCK_DB = -28; // ambient bed under narration; lower while the interviewer speaks
const gain = (db: number) => Math.pow(10, db / 20);

export const PramanPitch: React.FC<{ manifest: Manifest | null }> = ({ manifest }) => {
  const f = useCurrentFrame();
  if (!manifest) return <AbsoluteFill style={{ background: C.bg }} />;
  let at = 0;
  const starts = manifest.scenes.map((s) => { const from = at; at += s.frames; return { s, from }; });
  const duck = starts.find((x) => x.s.speaker);
  const total = manifest.totalFrames;
  const fadeOut = interpolate(f, [total - 45, total], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }); // 1.5 s master fade-out
  const fadeIn = interpolate(f, [0, 20], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const musicVol = (fr: number) => {
    let db = MUSIC_DB;
    if (duck) db = interpolate(fr, [duck.from - 10, duck.from + 10, duck.from + duck.s.frames - 10, duck.from + duck.s.frames + 20], [MUSIC_DB, DUCK_DB, DUCK_DB, MUSIC_DB], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
    return gain(db) * interpolate(fr, [0, 45], [0, 1], { extrapolateRight: "clamp" }) * interpolate(fr, [total - 45, total], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  };
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      {starts.map(({ s, from }) => (
        <Sequence key={s.id} from={from} durationInFrames={s.frames} name={s.id}>
          {s.kind === "card" ? <CardScene s={s} /> : <BrowserScene s={s} />}
        </Sequence>
      ))}
      <Audio src={staticFile("music.mp3")} volume={musicVol} />
      <Progress total={total} />
      <AbsoluteFill style={{ background: "#000", opacity: 1 - fadeOut, pointerEvents: "none" }} />
      <AbsoluteFill style={{ background: "#000", opacity: 1 - fadeIn, pointerEvents: "none" }} />
    </AbsoluteFill>
  );
};
