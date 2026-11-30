"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { API_URL, api } from "@/lib/api";
import { type Persona } from "@/features/mock-interview/schemas/types";
import { errorText } from "@/features/mock-interview/format";
import { useSession } from "@/features/mock-interview/hooks/useSession";
import { MIC_CONSTRAINTS, browserSttSupported, mediaStore } from "@/features/mock-interview/services/audio";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Loader } from "@/components/shared/Loader";
import { Avatar3D } from "@/features/mock-interview/components/Avatar3D";
import { Notice, Skeleton } from "@/features/mock-interview/components/bits";
import { cn } from "@/lib/utils";

interface Prep {
  persona: Persona;
  minutes: number;
  speech: { tts: "riva" | "browser"; asr: "riva" | "browser" };
  aiConfigured: boolean;
  resumed: boolean;
}

export function LobbyScreen() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const sess = useSession(id);
  const s = sess.data;
  const [opened, setOpened] = useState(false);

  // CODING_COMPLETED -> INTERVIEW_LOBBY (idempotent on the server)
  useEffect(() => {
    if (s?.state === "CODING_COMPLETED" && !opened) {
      setOpened(true);
      api(`/aimock/sessions/${id}/interview/lobby`, { body: {} }).then(() => qc.invalidateQueries({ queryKey: ["aimock"] })).catch(() => undefined);
    }
  }, [s?.state, opened, id, qc]);

  const ready = s && ["INTERVIEW_LOBBY", "INTERVIEW_IN_PROGRESS", "INTERRUPTED"].includes(s.state) && (s.state !== "INTERRUPTED" || s.resumeState === "INTERVIEW_IN_PROGRESS");
  const prep = useQuery({ queryKey: ["aimock", "prep", id], queryFn: () => api<Prep>(`/aimock/sessions/${id}/interview/prep`), enabled: Boolean(ready), staleTime: 30_000 });

  if (!s) return <Skeleton className="h-64" />;
  if (["INTERVIEW_COMPLETED", "EVALUATING", "COMPLETED"].includes(s.state)) {
    router.replace(`/student/practice/${id}/report`);
    return null;
  }
  if (!ready) {
    if (s.state === "CODING_COMPLETED") return <Loader title="Opening the lobby" />;
    return (
      <Notice tone="amber" title="The interview lobby is not open yet">
        Finish the earlier rounds first. <Link className="underline" href={`/student/practice/${id}`}>Back to the overview</Link>
      </Notice>
    );
  }
  if (!prep.data) return <Skeleton className="h-96" />;
  return <Lobby id={id} prep={prep.data} resumed={s.state !== "INTERVIEW_LOBBY"} />;
}

function Lobby({ id, prep, resumed }: { id: string; prep: Prep; resumed: boolean }) {
  const router = useRouter();
  const p = prep.persona;
  const [micState, setMicState] = useState<"idle" | "asking" | "ok" | "denied" | "none">("idle");
  const [level, setLevel] = useState(0);
  const [camState, setCamState] = useState<"off" | "asking" | "on" | "unavailable">("off");
  const [net, setNet] = useState<{ ms: number | null; ok: boolean } | null>(null);
  const [speakerOk, setSpeakerOk] = useState<boolean | null>(null);
  const [chatOnly, setChatOnly] = useState(false);
  const [c1, setC1] = useState(false);
  const [c2, setC2] = useState(false);
  const [record, setRecord] = useState(false);
  const [starting, setStarting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const raf = useRef<number>();
  const stopMeter = useRef<() => void>();

  const askMic = useCallback(async () => {
    setMicState("asking");
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error("no media"), { name: "NotFoundError" });
      const stream = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
      mediaStore.get().mic?.getTracks().forEach((t) => t.stop());
      mediaStore.set({ mic: stream });
      setMicState("ok");
      const ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Float32Array(an.fftSize);
      const loop = () => {
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        setLevel(Math.sqrt(sum / buf.length));
        raf.current = requestAnimationFrame(loop);
      };
      loop();
      stopMeter.current = () => {
        if (raf.current) cancelAnimationFrame(raf.current);
        void ctx.close();
      };
    } catch (e) {
      const n = (e as DOMException).name;
      setMicState(n === "NotAllowedError" || n === "SecurityError" ? "denied" : "none");
    }
  }, []);

  const toggleCam = async () => {
    if (camState === "on") {
      mediaStore.get().cam?.getTracks().forEach((t) => t.stop());
      mediaStore.set({ cam: null });
      setCamState("off");
      return;
    }
    setCamState("asking");
    try {
      const cam = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 360, facingMode: "user" } });
      mediaStore.set({ cam });
      setCamState("on");
    } catch {
      setCamState("unavailable");
    }
  };
  useEffect(() => {
    if (video.current) video.current.srcObject = camState === "on" ? mediaStore.get().cam : null;
  }, [camState]);

  const testNet = useCallback(async () => {
    const t0 = performance.now();
    try {
      const r = await fetch(`${API_URL}/health`, { cache: "no-store" });
      setNet({ ms: Math.round(performance.now() - t0), ok: r.ok });
    } catch {
      setNet({ ms: null, ok: false });
    }
  }, []);
  useEffect(() => {
    void testNet();
    return () => stopMeter.current?.();
  }, [testNet]);

  const testSpeaker = async () => {
    try {
      const ctx = new AudioContext();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 523;
      g.gain.setValueAtTime(0.0001, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.9);
      o.connect(g).connect(ctx.destination);
      o.start();
      o.stop(ctx.currentTime + 1);
      setTimeout(() => void ctx.close(), 1200);
      setSpeakerOk(null);
    } catch {
      setSpeakerOk(false);
    }
  };

  const sttOk = prep.speech.asr === "riva" || browserSttSupported();
  const canStart = (micState === "ok" || chatOnly) && (chatOnly || c1) && c2 && prep.aiConfigured && net?.ok !== false;

  const start = async () => {
    setStarting(true);
    setErr(null);
    stopMeter.current?.();
    mediaStore.set({ consent: { microphone: !chatOnly, storeTranscript: true, camera: camState === "on" && !chatOnly, recordAudio: record } });
    // The click is the user gesture the Fullscreen API needs. If it is refused the room still fills the viewport.
    try {
      await document.documentElement.requestFullscreen();
    } catch {
      /* fullscreen unavailable or declined: immersive layout instead */
    }
    router.push(`/student/practice/${id}/room`);
  };

  return (
    <div className="space-y-5">
      <div>
        <Link href={`/student/practice/${id}`} className="text-xs text-progress underline underline-offset-2">Back to overview</Link>
        <h1 className="mt-1 text-2xl font-semibold">Round 3 · Interview lobby</h1>
        <p className="text-sm text-muted-foreground">{resumed ? "Your interview is still open. Check your setup and rejoin where you left off." : "Check your setup, then enter the interview room."}</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <Card className="overflow-hidden">
          <div className="relative aspect-[4/3] w-full bg-[#0d1220]">
            {p.avatarPreview ? (
              <img src={p.avatarPreview} alt={`${p.name}, AI-generated video interviewer`} className="h-full w-full object-cover" />
            ) : (
              <Avatar3D persona={p} agent="waiting" analyser={null} fallbackEnergy={{ current: 0 }} compact />
            )}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-4 text-white">
              <p className="text-base font-medium">{p.name}</p>
              <p className="text-sm text-white/75">{p.title}</p>
            </div>
          </div>
          <CardContent className="space-y-2 text-sm">
            <p><b>{p.interviewType}</b> · about {prep.minutes} minutes</p>
            <p className="text-muted-foreground">{p.name} is a synthetic interviewer, not a real person. The conversation is generated live from what you say and from your approved profile: resume, skills, projects and the GitHub repositories you selected.</p>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardContent className="space-y-4">
              <h2 className="font-sans text-sm font-semibold">Equipment check</h2>
              <Check ok={micState === "ok"} fail={micState === "denied" || micState === "none"} title="Microphone" detail={micState === "ok" ? "Working. Speak to see the level move." : micState === "denied" ? "Permission was denied. Allow microphone access in your browser's site settings, then try again." : micState === "none" ? "No microphone was found." : "Required for the interview."}>
                {micState !== "ok" ? (
                  <div className="flex flex-wrap gap-1.5">
                    <Button variant="outline" disabled={micState === "asking"} onClick={askMic}>{micState === "asking" ? "Waiting..." : micState === "idle" ? "Allow microphone" : "Try again"}</Button>
                    <Button variant={chatOnly ? "default" : "ghost"} aria-pressed={chatOnly} onClick={() => setChatOnly(!chatOnly)}>{chatOnly ? "Chat only: selected" : "Continue with chat only"}</Button>
                  </div>
                ) : <Meter level={level} />}
              </Check>
              <Check ok={camState === "on"} neutral={camState !== "on"} title="Camera (optional)" detail={camState === "on" ? "Shown to you only. It is never recorded, stored or sent anywhere." : camState === "unavailable" ? "Camera unavailable. You can continue in microphone-only mode." : "Skip it to use microphone-only mode."}>
                <Button variant="outline" onClick={toggleCam} disabled={camState === "asking"}>{camState === "on" ? "Turn off" : "Turn on camera"}</Button>
              </Check>
              {camState === "on" && <video ref={video} autoPlay playsInline muted className="h-28 w-48 -scale-x-100 rounded-lg border border-border bg-black object-cover" aria-label="Camera preview" />}
              <Check ok={speakerOk === true} neutral={speakerOk === null} title="Speakers" detail="Play a tone and check you can hear it. Headphones are recommended so the interviewer does not echo.">
                <div className="flex gap-1.5">
                  <Button variant="outline" onClick={testSpeaker}>Play test tone</Button>
                  <Button variant="ghost" onClick={() => setSpeakerOk(true)}>I heard it</Button>
                </div>
              </Check>
              <Check ok={Boolean(net?.ok)} fail={net ? !net.ok : false} neutral={!net} title="Network" detail={net ? (net.ok ? `Connected to Praman (${net.ms} ms round trip).` : "Cannot reach the Praman server right now.") : "Checking..."}>
                <Button variant="ghost" onClick={testNet}>Re-test</Button>
              </Check>
              <Check ok={sttOk} fail={!sttOk} title="Speech recognition" detail={prep.speech.asr === "riva" ? "NVIDIA Riva speech recognition (streamed to the server)." : browserSttSupported() ? "Your browser's speech recognition (audio goes to your browser vendor's speech service)." : "Not supported in this browser. You can type your answers instead."} />
              <Check ok={prep.speech.tts === "riva"} neutral={prep.speech.tts !== "riva"} title="Interviewer voice" detail={prep.speech.tts === "riva" ? "NVIDIA Riva text-to-speech, streamed." : "Your browser's built-in voice (fallback). Lip-sync is approximate."} />
              {!prep.aiConfigured && <Notice tone="red" title="The AI provider is not configured">The interview cannot start until the server has NVIDIA_API_KEY set.</Notice>}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-3 text-sm">
              <h2 className="font-sans text-sm font-semibold">Before you start</h2>
              <ul className="list-disc space-y-1 pl-5 text-foreground/80">
                <li>Speak naturally. The interviewer listens until you pause, and you can interrupt it.</li>
                <li>It asks follow-up questions based on what you actually say, so answer in your own words.</li>
                <li>The room goes full screen and hides the rest of Praman. No scores are shown during the interview.</li>
                <li>It is practice. Nothing here affects your real placement eligibility, and you can end it at any time.</li>
              </ul>
              <label className="flex items-start gap-2.5 rounded-lg border border-border p-3">
                <input type="checkbox" className="mt-1" checked={c1} disabled={chatOnly} onChange={(e) => setC1(e.target.checked)} />
                <span><b>Microphone consent{chatOnly ? " (not needed in chat-only mode)" : " (required)"}.</b> I agree to use my microphone. My speech is transcribed as I talk{prep.speech.asr === "riva" ? " by NVIDIA Riva" : " by my browser"}, and the text is sent to an AI service to produce the interviewer&apos;s replies.</span>
              </label>
              <label className="flex items-start gap-2.5 rounded-lg border border-border p-3">
                <input type="checkbox" className="mt-1" checked={c2} onChange={(e) => setC2(e.target.checked)} />
                <span><b>Transcript storage (required).</b> I agree that the conversation transcript is saved so it can be evaluated and shown in my report. <b>Video is never recorded or stored.</b> Audio is recorded only if I tick the option below. I can delete the transcript later from my report.</span>
              </label>
              <label className="flex items-start gap-2.5 rounded-lg border border-border p-3">
                <input type="checkbox" className="mt-1" checked={record} onChange={(e) => setRecord(e.target.checked)} />
                <span><b>Record my audio (optional).</b> Save the interview audio (my voice and the interviewer's) privately so I can replay it from my history. Only I can play it, it is limited to 25 MB, and deleting the attempt or my account deletes it. I can leave this unticked and the interview works exactly the same.</span>
              </label>
              {err && <p className="text-blocked" role="alert">{errorText(err)}</p>}
              <div className="flex items-center gap-3 pt-1">
                <Button className="px-6 py-2.5" disabled={!canStart || starting} onClick={start}>{starting ? "Entering..." : resumed ? "Rejoin interview" : "Start interview"}</Button>
                {!canStart && <span className="text-xs text-muted-foreground">{micState !== "ok" && !chatOnly ? "Allow the microphone, or continue with chat only." : (!chatOnly && !c1) || !c2 ? "Tick the required consents to continue." : ""}</span>}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Meter({ level }: { level: number }) {
  const v = Math.min(1, level * 9);
  return (
    <div className="flex h-6 w-28 items-end gap-0.5" role="img" aria-label="Microphone level">
      {Array.from({ length: 12 }, (_, i) => <span key={i} className={cn("w-1.5 rounded-sm", v > i / 12 ? "bg-verified" : "bg-secondary")} style={{ height: `${25 + i * 6}%` }} />)}
    </div>
  );
}

function Check({ ok, fail, neutral, title, detail, children }: { ok?: boolean; fail?: boolean; neutral?: boolean; title: string; detail: string; children?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className={cn("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] text-white", fail ? "bg-blocked" : ok ? "bg-verified" : neutral ? "bg-secondary" : "bg-secondary")} aria-hidden>{fail ? "!" : ok ? "✓" : "·"}</span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">{detail}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}
