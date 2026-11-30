import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { C, mono, sans } from "./theme";

export const Logo: React.FC<{ size?: number }> = ({ size = 44 }) => (
  <div style={{ display: "flex", alignItems: "center", gap: size * 0.32, fontFamily: sans, fontWeight: 700, fontSize: size, color: C.text, letterSpacing: -1 }}>
    <svg width={size * 1.1} height={size * 1.1} viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill={C.good} /><path d="M7 12.5l3.2 3.2L17 9" stroke="#06281d" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
    Praman
  </div>
);

export const Backdrop: React.FC = () => (
  <AbsoluteFill style={{ background: `radial-gradient(1200px 700px at 78% 8%, rgba(99,102,241,0.22), transparent 60%), radial-gradient(900px 600px at 5% 100%, rgba(52,211,153,0.10), transparent 60%), ${C.bg}` }}>
    <AbsoluteFill style={{ backgroundImage: `linear-gradient(${C.line} 1px, transparent 1px), linear-gradient(90deg, ${C.line} 1px, transparent 1px)`, backgroundSize: "96px 96px", opacity: 0.25 }} />
  </AbsoluteFill>
);

const useIn = (start: number, damping = 18) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: f - start, fps, config: { damping, stiffness: 110 } });
};

/** s01: "Hello there! We are Team Coding Gurus" */
export const IntroCard: React.FC<{ lines: string[]; frames: number }> = ({ lines, frames }) => {
  const a = useIn(0), b = useIn(Math.round(frames * 0.28)), c = useIn(Math.round(frames * 0.58));
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
      <div style={{ opacity: a, transform: `translateY(${(1 - a) * 30}px)`, fontFamily: sans, fontWeight: 800, fontSize: 150, color: C.text, letterSpacing: -5 }}>{lines[0]}</div>
      <div style={{ opacity: b, transform: `translateY(${(1 - b) * 30}px)`, fontFamily: sans, fontWeight: 700, fontSize: 82, marginTop: 10, letterSpacing: -2, background: `linear-gradient(90deg, ${C.accent2}, ${C.good})`, WebkitBackgroundClip: "text", color: "transparent" }}>{lines[1]}</div>
      <div style={{ opacity: c, transform: `scale(${0.9 + 0.1 * c})`, marginTop: 70 }}><Logo size={64} /></div>
      <div style={{ opacity: c, fontFamily: mono, color: C.dim, fontSize: 26, letterSpacing: 8, marginTop: 24 }}>{lines[2].toUpperCase()}</div>
    </AbsoluteFill>
  );
};

/** s02: problem statement, one beat at a time. */
const PROBLEMS = [
  ["PROBLEM 01 · STUDENTS", "Unverified resume claims", "Skills on a resume are claims nobody has checked."],
  ["PROBLEM 02 · OFFICERS", "Manual shortlisting", "Days lost to spreadsheets, CGPA checks and row-by-row lists."],
  ["PROBLEM 03 · PREPARATION", "Unprepared students", "No honest picture of what a company expects."],
];
export const ProblemCard: React.FC<{ frames: number }> = ({ frames }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const len = Math.floor((frames * 0.92) / 3);
  const idx = Math.min(2, Math.floor(f / len));
  const local = f - idx * len;
  const pop = spring({ frame: local, fps, config: { damping: 18, stiffness: 120 } });
  const out = interpolate(local, [len - 6, len], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const [kick, head, sub] = PROBLEMS[idx];
  return (
    <AbsoluteFill style={{ justifyContent: "center", padding: "0 160px", opacity: idx === 2 ? 1 : out }}>
      <div style={{ fontFamily: mono, color: C.accent2, fontSize: 24, letterSpacing: 6, marginBottom: 20 }}>THE PROBLEM STATEMENT</div>
      <div style={{ transform: `translateY(${(1 - pop) * 36}px)`, opacity: pop }}>
        <div style={{ fontFamily: mono, color: C.warn, fontSize: 26, letterSpacing: 4, marginBottom: 24 }}>{kick}</div>
        <div style={{ fontFamily: sans, fontWeight: 800, color: C.text, fontSize: 116, lineHeight: 1.04, letterSpacing: -3, maxWidth: 1500 }}>{head}</div>
        <div style={{ fontFamily: sans, color: C.dim, fontSize: 40, marginTop: 32, maxWidth: 1250, lineHeight: 1.35 }}>{sub}</div>
      </div>
      <div style={{ position: "absolute", left: 160, bottom: 140, display: "flex", gap: 14 }}>
        {[0, 1, 2].map((i) => <div key={i} style={{ width: i === idx ? 64 : 22, height: 6, borderRadius: 3, background: i === idx ? C.accent2 : C.line }} />)}
      </div>
    </AbsoluteFill>
  );
};

/** s03: solution pillars. */
const PILLARS = [
  ["01", "Verified skills", "Evidence-backed profile with a three-tier trust model", C.good],
  ["02", "Reviewed automation", "Auto-shortlisting that an officer always approves", C.accent2],
  ["03", "Real practice", "AI mock interviews: aptitude, coding and a live voice round", C.warn],
] as const;
export const SolutionCard: React.FC<{ frames: number }> = ({ frames }) => {
  const head = useIn(0);
  const p0 = useIn(Math.round(frames * 0.22)), p1 = useIn(Math.round(frames * 0.42)), p2 = useIn(Math.round(frames * 0.62));
  const ps = [p0, p1, p2];
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
      <div style={{ opacity: head, transform: `translateY(${(1 - head) * 30}px)`, textAlign: "center", marginBottom: 70 }}>
        <div style={{ fontFamily: mono, color: C.accent2, fontSize: 24, letterSpacing: 8, marginBottom: 20 }}>OUR SOLUTION</div>
        <Logo size={110} />
      </div>
      <div style={{ display: "flex", gap: 36 }}>
        {PILLARS.map(([n, t, d, col], i) => (
          <div key={n} style={{ width: 500, padding: "34px 36px", borderRadius: 24, background: "rgba(17,19,27,0.9)", border: `1px solid ${C.line}`, opacity: ps[i], transform: `translateY(${(1 - ps[i]) * 50}px)` }}>
            <div style={{ fontFamily: mono, color: col, fontSize: 26, letterSpacing: 4 }}>{n}</div>
            <div style={{ fontFamily: sans, fontWeight: 700, color: C.text, fontSize: 48, marginTop: 14, letterSpacing: -1 }}>{t}</div>
            <div style={{ fontFamily: sans, color: C.dim, fontSize: 28, marginTop: 14, lineHeight: 1.35 }}>{d}</div>
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

/** s16: outro. */
export const OutroCard: React.FC<{ frames: number }> = ({ frames }) => {
  const a = useIn(0), b = useIn(Math.round(frames * 0.25)), c = useIn(Math.round(frames * 0.55));
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
      <div style={{ display: "flex", gap: 24, opacity: a, transform: `translateY(${(1 - a) * 24}px)` }}>
        {["Multi-college isolation", "Tamper-evident audit trail"].map((t) => (
          <div key={t} style={{ fontFamily: mono, fontSize: 26, letterSpacing: 2, color: C.text, padding: "14px 26px", borderRadius: 999, border: `1px solid ${C.line}`, background: "rgba(17,19,27,0.9)" }}>{t}</div>
        ))}
      </div>
      <div style={{ opacity: b, transform: `scale(${0.92 + 0.08 * b})`, marginTop: 60 }}><Logo size={150} /></div>
      <div style={{ opacity: b, fontFamily: mono, color: C.accent2, fontSize: 32, letterSpacing: 8, marginTop: 36 }}>PROOF BEFORE PLACEMENT</div>
      <div style={{ opacity: c, fontFamily: sans, fontWeight: 700, color: C.text, fontSize: 56, marginTop: 70, letterSpacing: -1 }}>Thank you, Team Coding Gurus.</div>
    </AbsoluteFill>
  );
};
