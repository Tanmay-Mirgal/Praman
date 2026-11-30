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
import { Captions, MessageSquare, Maximize, Mic, MicOff, Minimize, PhoneOff, Settings, Video, VideoOff } from "lucide-react";

const AGENT_LABEL: Record<Agent, string> = { listening: "Listening", thinking: "Thinking", speaking: "Speaking", waiting: "Waiting for your response", reconnecting: "Reconnecting" };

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

  const speaking = iv.agent === "speaking";
  const statusLine = connected ? AGENT_LABEL[iv.agent] : iv.phase === "connecting" ? "Connecting" : iv.phase === "reconnecting" ? "Reconnecting" : iv.phase === "ended" ? "Ended" : "Disconnected";

  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#202124] text-white" role="application" aria-label="Interview room">
      <div className="relative flex min-h-0 flex-1 gap-3 p-3">
        {/* stage */}
        <div className="relative min-h-0 min-w-0 flex-1">
          <div className={cn("relative h-full w-full overflow-hidden rounded-2xl bg-[#2b2c30] ring-2 transition-shadow duration-200", speaking ? "ring-[#8ab4f8] shadow-[0_0_0_4px_rgba(138,180,248,0.18)]" : "ring-transparent")}>
            {/* the interviewer */}
            <div className="absolute inset-0">
              {iv.avatar.status === "live" && iv.avatar.video ? (
                <AvatarVideo track={iv.avatar.video} name={persona.name} />
              ) : iv.avatar.status === "connecting" ? (
                <div className="flex h-full items-center justify-center text-sm text-white/60">Connecting to the interviewer...</div>
              ) : head !== "failed" ? (
                <Avatar3D persona={persona} agent={iv.agent} analyser={iv.analyser} fallbackEnergy={iv.fallbackEnergy} onStatus={setHead} />
              ) : (
                <VoiceOnly persona={persona} agent={iv.agent} level={iv.micOn ? iv.level : 0} />
              )}
              {head === "loading" && iv.avatar.status !== "live" && iv.avatar.status !== "connecting" && <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-white/60">Preparing the interviewer...</div>}
            </div>
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/60 to-transparent" aria-hidden />

            {/* tile label */}
            <div className="absolute bottom-3 left-3 flex items-center gap-2 rounded-lg bg-black/55 py-1 pl-2 pr-3 text-sm backdrop-blur" role="status" aria-live="polite">
              <span className={cn("flex size-5 items-center justify-center rounded-full", speaking ? "bg-[#8ab4f8] text-[#202124]" : "bg-white/15 text-white/80")} aria-hidden>
                {speaking ? <SpeakingBars /> : <Mic className="size-3" />}
              </span>
              <span className="font-medium">{persona.name}</span>
              <span className="hidden text-xs text-white/60 sm:inline">{persona.title}</span>
              <span className="text-xs text-white/50">· {iv.agent === "waiting" ? "Waiting for you" : AGENT_LABEL[iv.agent]}</span>
            </div>
            <span className="absolute left-3 top-3 rounded-md bg-black/45 px-2 py-0.5 text-[11px] text-white/70 backdrop-blur">AI interviewer</span>

            {/* notices */}
            <div className="absolute inset-x-0 top-3 flex flex-col items-center gap-2 px-16" aria-live="polite">
              {iv.avatar.status === "live" && <Chip tone="gray">AI-generated video interviewer for practice. Not a real person.</Chip>}
              {iv.voiceKind === "browser" && connected && <Chip tone="amber">Voice-only fallback: the interviewer is using your browser&apos;s voice, so lip-sync is approximate.</Chip>}
              {iv.chatOnly && connected && <Chip tone="amber">Chat-only interview: no microphone is in use. Type your answers in the chat panel.</Chip>}
              {!iv.chatOnly && iv.sttKind === "none" && connected && <Chip tone="amber">Speech recognition is not available in this browser. Type your answers in the chat panel.</Chip>}
              {head === "failed" && iv.avatar.status !== "live" && <Chip tone="amber">Voice-only interview: the 3D interviewer could not be shown on this device. The conversation is the same.</Chip>}
              {iv.notice && <Chip tone="gray" onClose={() => iv.setNotice(null)}>{iv.notice}</Chip>}
              {iv.phase === "reconnecting" && <Chip tone="red">Connection lost. Reconnecting; your interview is saved and the clock is paused.</Chip>}
            </div>

            {/* captions, Meet style */}
            {captions && (lastAi || iv.studentCaption) && (
              <div className="absolute inset-x-0 bottom-14 mx-auto max-w-3xl space-y-1.5 px-4 text-center sm:bottom-4 sm:right-60 sm:mx-0 sm:max-w-none sm:pl-56" aria-live="off">
                {lastAi && (
                  <p className="rounded-lg bg-black/70 px-4 py-2 text-left text-[15px] leading-snug backdrop-blur">
                    <span className="mb-0.5 block text-xs font-medium text-[#8ab4f8]">{persona.name}</span>
                    {lastAi}
                  </p>
                )}
                {iv.studentCaption && (
                  <p className="rounded-lg bg-black/70 px-4 py-1.5 text-left text-sm text-white/85 backdrop-blur">
                    <span className="mr-2 text-xs font-medium text-emerald-300">You</span>
                    {iv.studentCaption}
                  </p>
                )}
              </div>
            )}

            {/* your tile */}
            <div className="absolute bottom-3 right-3 h-28 w-44 overflow-hidden rounded-xl bg-[#3c4043] shadow-xl ring-1 ring-white/15 sm:h-36 sm:w-56" aria-label="Your camera preview (not recorded)">
              {mediaStore.get().cam && camOn ? (
                <video ref={video} autoPlay playsInline muted className="h-full w-full -scale-x-100 object-cover" />
              ) : (
                <div className="flex h-full items-center justify-center">
                  <span className="flex size-14 items-center justify-center rounded-full bg-[#5f6368] text-xl font-medium">You</span>
                </div>
              )}
              <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1.5 rounded-md bg-black/55 px-1.5 py-0.5 text-xs backdrop-blur">
                {!iv.chatOnly && !iv.micOn ? <MicOff className="size-3 text-red-300" aria-hidden /> : <Mic className="size-3 text-white/80" aria-hidden />}
                You
              </span>
            </div>
          </div>
        </div>
        {chatOpen && <ChatPanel lines={iv.lines} onSend={iv.sendChat} canSend={connected} interviewerName={persona.name} onClose={() => setChatOpen(false)} />}
      </div>

      {iv.phase === "error" && (
        <div className="mx-3 mb-2 rounded-xl bg-blocked/20 px-4 py-3 text-center text-sm" role="alert">
          {iv.error}
          <div className="mt-2 flex justify-center gap-2">
            <Button variant="outline" className="border-white/30 bg-transparent text-white hover:bg-white/10" onClick={iv.retryNow}>Try again</Button>
            <Button variant="outline" className="border-white/30 bg-transparent text-white hover:bg-white/10" onClick={() => router.replace(`/student/practice/${sessionId}`)}>Leave room</Button>
          </div>
        </div>
      )}

      {/* control bar */}
      <div className="relative grid grid-cols-1 items-center gap-2 px-4 pb-3 pt-1 md:grid-cols-[1fr_auto_1fr]">
        <div className="hidden min-w-0 items-center gap-3 md:flex">
          <InterviewTimer elapsed={iv.elapsed} planned={iv.planned} wrapping={iv.stage.stage === "WRAPPING_UP" || iv.stage.stage === "COMPLETED"} className="text-left" />
          <span className="h-8 w-px bg-white/15" aria-hidden />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">Mock interview</p>
            <div className="flex items-center gap-1.5">
              <span className={cn("h-1.5 w-1.5 rounded-full", connected ? "bg-verified" : iv.phase === "reconnecting" || iv.phase === "connecting" ? "animate-pulse bg-attention" : "bg-blocked")} aria-hidden />
              <span className="text-xs text-white/60">{statusLine}</span>
              <StageBadge stage={iv.stage.stage} questionIndex={iv.stage.questionIndex} maxQuestions={iv.stage.maxQuestions} />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {!iv.chatOnly && (
            <div className={cn("flex items-center rounded-full", iv.micOn ? "bg-[#3c4043]" : "bg-[#ea4335]")}>
              <Control kind="device" on={iv.micOn} label={iv.micOn ? "Mute microphone" : "Unmute microphone"} onClick={() => iv.setMicOn(!iv.micOn)} off="Microphone off" bare>
                {iv.micOn ? <Mic className="size-5" aria-hidden /> : <MicOff className="size-5" aria-hidden />}
              </Control>
              <MicMeter level={iv.micOn ? iv.level : 0} />
            </div>
          )}
          {mediaStore.get().cam ? (
            <Control kind="device" on={camOn} label={camOn ? "Turn camera off" : "Turn camera on"} onClick={toggleCam} off="Camera off">
              {camOn ? <Video className="size-5" aria-hidden /> : <VideoOff className="size-5" aria-hidden />}
            </Control>
          ) : (
            <span className="rounded-full bg-[#3c4043] px-3.5 py-2.5 text-xs text-white/65">{iv.chatOnly ? "Chat-only mode" : "Microphone-only mode"}</span>
          )}
          <Control kind="toggle" on={captions} label={captions ? "Hide captions" : "Show captions"} onClick={() => setCaptions(!captions)} off="Captions off"><Captions className="size-5" aria-hidden /></Control>
          <button
            onClick={() => setConfirmEnd(true)}
            aria-label="End interview"
            title="End interview"
            className="flex h-12 w-[4.5rem] items-center justify-center rounded-full bg-[#ea4335] text-white transition-colors hover:bg-[#d93025]"
          >
            <PhoneOff className="size-5" aria-hidden />
          </button>
        </div>

        <div className="relative flex items-center justify-center gap-2.5 md:justify-end">
          <Control kind="toggle" on={audioOpen} label="Audio settings" onClick={() => setAudioOpen(!audioOpen)} off="Audio settings"><Settings className="size-5" aria-hidden /></Control>
          <Control kind="toggle" on={full} label={full ? "Exit full screen" : "Enter full screen"} onClick={() => (full ? void document.exitFullscreen().catch(() => undefined) : enterFull())} off="Enter full screen">
            {full ? <Minimize className="size-5" aria-hidden /> : <Maximize className="size-5" aria-hidden />}
          </Control>
          <Control kind="toggle" on={chatOpen} label={chatOpen ? "Hide chat panel" : "Show chat panel"} onClick={() => setChatOpen(!chatOpen)} off="Chat hidden"><MessageSquare className="size-5" aria-hidden /></Control>
          {audioOpen && (
            <div className="absolute bottom-16 right-0 w-64 rounded-2xl border border-white/10 bg-[#2b2c30] p-4 text-sm shadow-2xl">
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

function Control({ on, kind, label, off, onClick, children, bare }: { on: boolean; kind: "device" | "toggle"; label: string; off: string; onClick: () => void; children: React.ReactNode; bare?: boolean }) {
  // Devices (mic, camera) go red when off, like a call; panels (captions, settings, chat) light up when open.
  const tone = bare ? "hover:bg-white/10" : kind === "device" ? (on ? "bg-[#3c4043] hover:bg-[#4a4d51]" : "bg-[#ea4335] hover:bg-[#d93025]") : on ? "bg-[#8ab4f8] text-[#202124] hover:bg-[#a8c7fa]" : "bg-[#3c4043] hover:bg-[#4a4d51]";
  return (
    <button onClick={onClick} aria-label={label} aria-pressed={on} title={on ? label : off} className={cn("flex h-12 w-12 items-center justify-center rounded-full transition-colors", tone)}>
      {children}
    </button>
  );
}

function MicMeter({ level }: { level: number }) {
  const v = Math.min(1, level * 9);
  return (
    <div className="flex h-4 w-9 items-end gap-0.5 pr-3" role="img" aria-label="Microphone level">
      {Array.from({ length: 5 }, (_, i) => <span key={i} className={cn("w-1 rounded-sm transition-all", v > i / 5 ? "bg-emerald-300" : "bg-white/25")} style={{ height: `${35 + i * 16}%` }} />)}
    </div>
  );
}

function SpeakingBars() {
  return (
    <span className="flex h-3 items-end gap-px" aria-hidden>
      {[0, 1, 2].map((i) => <span key={i} className="w-0.5 animate-pulse rounded-sm bg-current" style={{ height: `${50 + i * 25}%`, animationDelay: `${i * 120}ms` }} />)}
    </span>
  );
}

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
