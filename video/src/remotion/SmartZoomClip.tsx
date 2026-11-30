import React from "react";
import { AbsoluteFill, interpolate, OffthreadVideo, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { C } from "./theme";

/** One camera move. Times are scene seconds. x/y are the zoom origin (0-1 of the frame); scale is the peak zoom. */
export interface ZoomKey {
  atSec: number;
  durSec: number;
  x: number;
  y: number;
  scale: number;
  /** Slow push-in: scale travels linearly from `scale` to `scaleEnd` while the key is held. */
  push?: boolean;
  scaleEnd?: number;
  /** Optional spotlight rectangle (0-1 of the unzoomed frame): soft glow ring drawn on the video while zoomed. */
  focus?: { x: number; y: number; w: number; h: number };
  inSec?: number;
  outSec?: number;
}

const SPRING = { damping: 200, stiffness: 90, mass: 1 } as const; // critically damped: smooth, no overshoot

/** Spring-driven zoom-in / hold / zoom-out about a chosen origin, with a vignette that follows the focus. */
export const SmartZoomClip: React.FC<{ src: string; playbackRate?: number; keys: ZoomKey[]; muted?: boolean }> = ({ src, playbackRate = 1, keys, muted = true }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  let best: { k: ZoomKey; amt: number; scale: number } | null = null;
  for (const z of keys) {
    const inF = Math.round((z.inSec ?? 0.7) * fps);
    const outF = Math.round((z.outSec ?? 0.8) * fps);
    const at = Math.round(z.atSec * fps);
    const end = at + Math.round(z.durSec * fps);
    const up = spring({ frame: frame - at, fps, config: SPRING, durationInFrames: inF });
    const down = spring({ frame: frame - end, fps, config: SPRING, durationInFrames: outF });
    const amt = Math.max(0, Math.min(1, up - down));
    if (amt <= 0.001 || (z.push && frame >= end)) continue;
    const peak = z.push ? interpolate(frame, [at, end], [z.scale, z.scaleEnd ?? z.scale], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) : z.scale;
    // A push-in starts at 1.0 and never "springs": its amount is already full, the scale itself travels.
    const scale = z.push ? peak : 1 + (peak - 1) * amt;
    const shown = z.push ? Math.min(1, (scale - 1) / 0.2) : amt;
    if (!best || shown > best.amt) best = { k: z, amt: shown, scale };
  }
  // After a push-in ends, pull back smoothly instead of snapping.
  for (const z of keys) {
    if (!z.push) continue;
    const end = Math.round((z.atSec + z.durSec) * fps);
    const back = spring({ frame: frame - end, fps, config: SPRING, durationInFrames: Math.round((z.outSec ?? 0.9) * fps) });
    if (frame >= end && back < 0.999) {
      const s = 1 + ((z.scaleEnd ?? z.scale) - 1) * (1 - back);
      if (!best || s > best.scale) best = { k: z, amt: 1 - back, scale: s };
    }
  }
  const origin = best ? `${best.k.x * 100}% ${best.k.y * 100}%` : "50% 50%";
  const scale = best?.scale ?? 1;
  const amt = best?.amt ?? 0;
  const k = best?.k;
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      <AbsoluteFill style={{ transform: `scale(${scale})`, transformOrigin: origin, willChange: "transform" }}>
        <OffthreadVideo src={src} playbackRate={playbackRate} style={{ width: "100%", height: "100%", objectFit: "cover" }} muted={muted} />
        {k?.focus && (
          <div
            style={{
              position: "absolute",
              left: `${k.focus.x * 100}%`,
              top: `${k.focus.y * 100}%`,
              width: `${k.focus.w * 100}%`,
              height: `${k.focus.h * 100}%`,
              borderRadius: 16,
              border: `3px solid ${C.accent2}`,
              boxShadow: "0 0 0 1px rgba(255,255,255,0.18), 0 0 46px 6px rgba(99,102,241,0.55)",
              opacity: amt * 0.9,
              pointerEvents: "none",
            }}
          />
        )}
      </AbsoluteFill>
      {/* Focus shadow: darkens everything away from the zoom origin only while the camera is pushed in. */}
      <AbsoluteFill
        style={{
          pointerEvents: "none",
          opacity: Math.min(1, amt * 1.15),
          background: `radial-gradient(ellipse 62% 62% at ${k ? k.x * 100 : 50}% ${k ? k.y * 100 : 50}%, rgba(4,5,12,0) 38%, rgba(4,5,12,0.52) 100%)`,
        }}
      />
    </AbsoluteFill>
  );
};
