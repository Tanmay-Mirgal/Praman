"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { type Persona } from "@/features/mock-interview/schemas/types";
import { mediaStore } from "@/features/mock-interview/services/audio";
import { useInterview, type Agent } from "@/features/mock-interview/hooks/useInterview";
import { cn } from "@/lib/utils";
import { Avatar3D } from "./Avatar3D";
import { ChatPanel } from "./ChatPanel";
import { InterviewTimer } from "./InterviewTimer";
import { StageBadge } from "./StageBadge";
import { MessageSquare } from "lucide-react";

const AGENT_LABEL: Record<Agent, string> = { listening: "Listening", thinking: "Thinking", speaking: "Speaking", waiting: "Waiting for your response", reconnecting: "Reconnecting" };
const AGENT_DOT: Record<Agent, string> = { listening: "bg-verified", thinking: "bg-attention", speaking: "bg-progress", waiting: "bg-white/50", reconnecting: "bg-blocked" };

export function InterviewRoom({ sessionId, persona }: { sessionId: string; persona: Persona & { name: string; title: string } }) {
  const router = useRouter();
  const [captions, setCaptions] = useState(true);
  const [head, setHead] = useState<"loading" | "ready" | "failed">("loading");
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);
  const [camOn, setCamOn] = useState(Boolean(mediaStore.get().cam));
  const [full, setFull] = useState(false);
  const video = useRef<HTMLVideoElement>(null);

  const [chatOpen, setChatOpen] = useState(false);
  const iv = useInterview({
    sessionId,
    gender: persona.gender,
    onEnded: () => {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      router.replace(`/student/practice/${sessionId}/report`);
    },
  });

  useEffect(() => {
    const on = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", on);
    on();
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  useEffect(() => {
    const cam = mediaStore.get().cam;
    if (video.current && cam) video.current.srcObject = camOn ? cam : null;
  }, [camOn]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const toggleCam = () => {
    const cam = mediaStore.get().cam;
    if (!cam) return;
    const next = !camOn;
    cam.getVideoTracks().forEach((t) => (t.enabled = next));
    setCamOn(next);
  };
  const enterFull = () => void document.documentElement.requestFullscreen().catch(() => undefined);

  // With no microphone, or no speech recognition in this browser, typing is the way in: open the chat for them.
  useEffect(() => {
    if (iv.chatOnly || (iv.sttKind === "none" && iv.phase === "live")) setChatOpen(true);
  }, [iv.chatOnly, iv.sttKind, iv.phase]);

  const lastAi = useMemo(() => iv.aiCaption || [...iv.lines].reverse().find((l) => l.role === "interviewer")?.text || "", [iv.aiCaption, iv.lines]);
  const connected = iv.phase === "live";

  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-sidebar text-white" role="application" aria-label="Interview room">
      <div className="relative flex min-h-0 flex-1">
      <div className="relative min-h-0 min-w-0 flex-1">
        {/* the interviewer */}
        <div className="absolute inset-0">
          {iv.avatar.status === "live" && iv.avatar.video ? (
            <AvatarVideo track={iv.avatar.video} name={persona.name} />
          ) : iv.avatar.status === "connecting" ? (
            <div className="flex h-full items-center justify-center bg-sidebar text-sm text-white/60">Connecting to the interviewer...</div>
          ) : head !== "failed" ? (
            <Avatar3D persona={persona} agent={iv.agent} analyser={iv.analyser} fallbackEnergy={iv.fallbackEnergy} onStatus={setHead} />
          ) : (
            <VoiceOnly persona={persona} agent={iv.agent} level={iv.micOn ? iv.level : 0} />
          )}
          {head === "loading" && iv.avatar.status !== "live" && iv.avatar.status !== "connecting" && <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-white/60">Preparing the interviewer...</div>}
        </div>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-black/70 to-transparent" aria-hidden />

        {/* top bar */}
        <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-4">
          <div className="rounded-xl bg-black/45 px-3.5 py-2 backdrop-blur">
            <p className="text-sm font-medium">{persona.name}</p>
            <p className="text-xs text-white/65">{persona.title}</p>
            <p className="mt-1 flex items-center gap-1.5 text-xs" role="status" aria-live="polite">
              <span className={cn("h-2 w-2 rounded-full", AGENT_DOT[iv.agent], iv.agent === "speaking" && "animate-pulse")} aria-hidden />
              {AGENT_LABEL[iv.agent]}
            </p>
            <StageBadge stage={iv.stage.stage} questionIndex={iv.stage.questionIndex} maxQuestions={iv.stage.maxQuestions} />
          </div>
          <div className="flex flex-col items-end gap-2">
            <div className="rounded-xl bg-black/45 px-3.5 py-2 text-right backdrop-blur">
              <InterviewTimer elapsed={iv.elapsed} planned={iv.planned} wrapping={iv.stage.stage === "WRAPPING_UP" || iv.stage.stage === "COMPLETED"} />
              <p className="flex items-center justify-end gap-1.5 text-xs text-white/65">
                <span className={cn("h-1.5 w-1.5 rounded-full", connected ? "bg-verified" : iv.phase === "reconnecting" || iv.phase === "connecting" ? "bg-attention animate-pulse" : "bg-blocked")} aria-hidden />
                {connected ? "Connected" : iv.phase === "connecting" ? "Connecting" : iv.phase === "reconnecting" ? "Reconnecting" : iv.phase === "ended" ? "Ended" : "Disconnected"}
              </p>
            </div>
            {!full && <Button onClick={enterFull} variant="secondary" size="sm" className="bg-black/45 text-white backdrop-blur hover:bg-black/60">Enter full screen</Button>}
          </div>
        </div>

        {/* notices */}
        <div className="absolute inset-x-0 top-24 flex flex-col items-center gap-2 px-4" aria-live="polite">
          {iv.avatar.status === "live" && <Chip tone="gray">AI-generated video interviewer for practice. Not a real person.</Chip>}
          {iv.voiceKind === "browser" && connected && <Chip tone="amber">Voice-only fallback: the interviewer is using your browser&apos;s voice, so lip-sync is approximate.</Chip>}
          {iv.chatOnly && connected && <Chip tone="amber">Chat-only interview: no microphone is in use. Type your answers in the chat panel.</Chip>}
          {!iv.chatOnly && iv.sttKind === "none" && connected && <Chip tone="amber">Speech recognition is not available in this browser. Type your answers in the chat panel.</Chip>}
          {head === "failed" && iv.avatar.status !== "live" && <Chip tone="amber">Voice-only interview: the 3D interviewer could not be shown on this device. The conversation is the same.</Chip>}
          {iv.notice && <Chip tone="gray" onClose={() => iv.setNotice(null)}>{iv.notice}</Chip>}
          {iv.phase === "reconnecting" && <Chip tone="red">Connection lost. Reconnecting; your interview is saved and the clock is paused.</Chip>}
        </div>

        {/* captions */}
        {captions && (lastAi || iv.studentCaption) && (
          <div className="absolute inset-x-0 bottom-4 mx-auto max-w-3xl space-y-1.5 px-4 text-center" aria-live="off">
            {lastAi && <p className="rounded-lg bg-black/55 px-4 py-2 text-[15px] leading-snug backdrop-blur">{lastAi}</p>}
            {iv.studentCaption && <p className="inline-block rounded-lg bg-white/15 px-3 py-1.5 text-sm text-white/85 backdrop-blur">{iv.studentCaption}</p>}
          </div>
        )}

        {/* your camera */}
        {mediaStore.get().cam && camOn && (
          <video ref={video} autoPlay playsInline muted className="absolute right-4 top-28 h-28 w-44 -scale-x-100 rounded-xl border border-white/20 bg-black object-cover shadow-xl sm:h-32 sm:w-52" aria-label="Your camera preview (not recorded)" />
        )}
      </div>
      {chatOpen && <ChatPanel lines={iv.lines} onSend={iv.sendChat} canSend={connected} interviewerName={persona.name} onClose={() => setChatOpen(false)} />}
      </div>

      {iv.phase === "error" && (
        <div className="border-t border-white/10 bg-blocked/20 px-4 py-3 text-center text-sm" role="alert">
          {iv.error}
          <div className="mt-2 flex justify-center gap-2">
            <Button variant="outline" className="border-white/30 bg-transparent text-white hover:bg-white/10" onClick={iv.retryNow}>Try again</Button>
            <Button variant="outline" className="border-white/30 bg-transparent text-white hover:bg-white/10" onClick={() => router.replace(`/student/practice/${sessionId}`)}>Leave room</Button>
          </div>
        </div>
      )}

      {/* controls */}
      <div className="relative flex items-center justify-center gap-2 border-t border-white/10 bg-black/70 px-4 py-3 backdrop-blur">
        {!iv.chatOnly && (
          <>
            <Control on={iv.micOn} label={iv.micOn ? "Mute microphone" : "Unmute microphone"} onClick={() => iv.setMicOn(!iv.micOn)} off="Microphone off">
              <Mic off={!iv.micOn} />
            </Control>
            <MicMeter level={iv.micOn ? iv.level : 0} />
          </>
        )}
        <Control on={chatOpen} label={chatOpen ? "Hide chat panel" : "Show chat panel"} onClick={() => setChatOpen(!chatOpen)} off="Chat hidden"><MessageSquare className="size-[18px]" aria-hidden /></Control>
        {mediaStore.get().cam ? (
          <Control on={camOn} label={camOn ? "Turn camera off" : "Turn camera on"} onClick={toggleCam} off="Camera off"><Cam off={!camOn} /></Control>
        ) : (
          <span className="rounded-full bg-white/10 px-3 py-2 text-xs text-white/60">{iv.chatOnly ? "Chat-only mode" : "Microphone-only mode"}</span>
        )}
        <Control on={captions} label={captions ? "Hide captions" : "Show captions"} onClick={() => setCaptions(!captions)} off="Captions off"><span className="text-xs font-semibold">CC</span></Control>
        <div className="relative">
          <Control on={audioOpen} label="Audio settings" onClick={() => setAudioOpen(!audioOpen)} off="Audio settings"><span className="text-sm">⚙</span></Control>
          {audioOpen && (
            <div className="absolute bottom-14 left-1/2 w-64 -translate-x-1/2 rounded-xl border border-white/15 bg-[#151b2c] p-4 text-sm shadow-2xl">
              <label className="block text-xs text-white/70" htmlFor="vol">Interviewer volume</label>
              <input id="vol" type="range" min={0} max={1.5} step={0.05} value={iv.volume} onChange={(e) => iv.setVolume(Number(e.target.value))} className="mt-1 w-full" />
              <dl className="mt-3 space-y-1 text-xs text-white/60">
                <div className="flex justify-between"><dt>Speech recognition</dt><dd>{iv.sttKind === "riva" ? "NVIDIA Riva" : iv.sttKind === "browser" ? "Browser" : "Typed"}</dd></div>
                <div className="flex justify-between"><dt>Interviewer voice</dt><dd>{iv.voiceKind === "riva" ? "NVIDIA Riva" : "Browser (fallback)"}</dd></div>
                <div className="flex justify-between"><dt>Last reply delay</dt><dd>{iv.latencyMs === null ? "-" : `${(iv.latencyMs / 1000).toFixed(1)} s`}</dd></div>
              </dl>
              <p className="mt-2 text-[11px] text-white/45">Wearing headphones avoids the interviewer&apos;s voice reaching your microphone.</p>
            </div>
          )}
        </div>
        <Button variant="destructive" className="ml-2" onClick={() => setConfirmEnd(true)}>End interview</Button>
      </div>

      <Dialog open={confirmEnd} onOpenChange={setConfirmEnd}>
        <DialogContent title="End the interview now?">
          <p className="text-sm text-foreground/80">The interview will close and your report will be prepared from what has been said so far. A very short conversation may not be enough to score fairly.</p>
          <div className="mt-4 flex justify-end gap-2">
            <DialogClose render={<Button variant="outline" />}>Keep going</DialogClose>
            <Button variant="destructive" onClick={() => { setConfirmEnd(false); iv.end(); }}>End interview</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Photoreal interviewer: the LiveAvatar video track from LiveKit. The track carries picture only; its audio plays separately. */
function AvatarVideo({ track, name }: { track: MediaStreamTrack; name: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = new MediaStream([track]);
  }, [track]);
  return <video ref={ref} autoPlay playsInline muted className="h-full w-full bg-black object-cover" aria-label={`${name}, AI-generated video interviewer`} />;
}

function Chip({ tone, children, onClose }: { tone: "amber" | "red" | "gray"; children: React.ReactNode; onClose?: () => void }) {
  const t = { amber: "bg-attention/25 text-amber-100", red: "bg-blocked/35 text-red-50", gray: "bg-white/15 text-white/90" }[tone];
  return (
    <p className={cn("max-w-xl rounded-full px-4 py-1.5 text-center text-xs backdrop-blur", t)}>
      {children}
      {onClose && <Button variant="link" size="sm" className="ml-2 h-auto p-0 text-inherit" onClick={onClose}>Dismiss</Button>}
    </p>
  );
}

function Control({ on, label, off, onClick, children }: { on: boolean; label: string; off: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-label={label} aria-pressed={on} title={on ? label : off} className={cn("flex h-11 w-11 items-center justify-center rounded-full border transition-colors", on ? "border-white/20 bg-white/10 hover:bg-white/20" : "border-blocked/50 bg-blocked/30 hover:bg-blocked/40")}>
      {children}
    </button>
  );
}

function MicMeter({ level }: { level: number }) {
  const v = Math.min(1, level * 9);
  return (
    <div className="flex h-5 w-16 items-end gap-0.5" role="img" aria-label="Microphone level">
      {Array.from({ length: 8 }, (_, i) => <span key={i} className={cn("w-1.5 rounded-sm transition-all", v > i / 8 ? "bg-verified" : "bg-white/15")} style={{ height: `${30 + i * 10}%` }} />)}
    </div>
  );
}

const Mic = ({ off }: { off: boolean }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" />{off && <path d="M3 3l18 18" />}</svg>
);
const Cam = ({ off }: { off: boolean }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><rect x="3" y="6" width="12" height="12" rx="2" /><path d="M15 10l6-3v10l-6-3" />{off && <path d="M3 3l18 18" />}</svg>
);

/** Honest fallback when 3D cannot run (no WebGL, or the model failed): initials and a ring that shows who is talking. It does not pretend to be a face. */
function VoiceOnly({ persona, agent, level }: { persona: { name: string; title: string }; agent: Agent; level: number }) {
  const initials = persona.name.replace(/^Dr\.\s*/, "").split(/\s+/).map((w) => w[0]).join("").slice(0, 2);
  const heard = agent === "listening" ? Math.min(1, level * 9) : 0; // your own voice level, while it is your turn
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 bg-gradient-to-b from-[#121a2e] to-[#0b0f1a]" role="status" aria-label={`${persona.name}, voice-only interviewer: ${AGENT_LABEL[agent]}`}>
      <div
        className={cn("flex h-36 w-36 items-center justify-center rounded-full border-2 font-display text-5xl transition-shadow", agent === "speaking" ? "animate-pulse border-progress shadow-[0_0_48px_rgba(36,87,197,0.55)]" : agent === "thinking" ? "border-attention/60" : "border-white/20")}
        style={heard > 0 ? { boxShadow: `0 0 ${12 + heard * 40}px rgba(61,140,100,${0.25 + heard * 0.4})` } : undefined}
      >
        {initials}
      </div>
      <p className="text-lg">{persona.name}</p>
      <p className="text-sm text-white/60">{persona.title} · voice-only</p>
      <p className="max-w-xs text-center text-xs text-white/45">The 3D interviewer is not available on this device. The interview works the same: speak or use the chat panel.</p>
    </div>
  );
}
