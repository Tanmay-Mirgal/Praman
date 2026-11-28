"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { API_URL, api, type ProfileView, type RoadmapView } from "@/lib/api";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Loader, Loading, SkillBadge } from "@/components/ui/primitives";
import { useToast } from "@/components/providers";
import { fmtDate, useProfile } from "@/components/wizard";

const edit = (step: number) => `/onboarding?step=${step}&edit=1`;

function Tile({ title, step, label, className = "", children }: { title: string; step?: number; label?: string; className?: string; children: React.ReactNode }) {
  return (
    <Card className={`flex flex-col p-5 ${className}`}>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-base font-semibold">{title}</h3>
        {step !== undefined && (
          <Link href={edit(step)} aria-label={label} className="rounded-md px-2 py-1 text-sm text-claim hover:bg-line/60 hover:text-ink">
            Edit
          </Link>
        )}
      </div>
      {children}
    </Card>
  );
}

function Num({ n, label }: { n: number; label: string }) {
  return (
    <div className="rounded-lg bg-line/40 px-3 py-2">
      <p className="text-2xl font-semibold leading-none">{n}</p>
      <p className="mt-1 text-xs text-claim">{label}</p>
    </div>
  );
}

const GROUPS = [
  { key: "language", label: "Languages" },
  { key: "framework", label: "Frameworks" },
  { key: "database", label: "Databases" },
  { key: "tool", label: "Tools" },
  { key: "concept", label: "Concepts" },
] as const;
const DOT = { verified: "bg-seal", evidence_linked: "bg-evid", self_declared: "bg-lapse" } as const;
const LABEL = { verified: "Verified", evidence_linked: "In Progress", self_declared: "Unverified" } as const;
const WHY = {
  verified: "Verified: you passed this skill's test (80%+), a scored assessment met the rubric, or an officer confirmed it.",
  evidence_linked: "In Progress: a project or achievement supports this skill, but it has not passed a skill test or been confirmed by an officer yet.",
  self_declared: "Unverified: you listed this skill and nothing on your profile proves it yet.",
} as const;

/** Slide-over with the proof behind one skill. The profile stays a summary; detail lives here. */
function SkillDrawer({ skill, onClose }: { skill: ProfileView["skills"][number]; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-ink/40" onClick={onClose}>
      <aside role="dialog" aria-modal="true" aria-label={`${skill.name} proof`} className="h-full w-full max-w-md overflow-y-auto bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-xl font-semibold">{skill.name}</h3>
            <p className="mt-1 flex items-center gap-2 text-sm text-claim">
              <i aria-hidden className={`h-2 w-2 rounded-full ${DOT[skill.status]}`} />
              {LABEL[skill.status]}
            </p>
          </div>
          <Button variant="ghost" onClick={onClose} aria-label="Close">
            Close
          </Button>
        </div>
        <h4 className="mt-6 text-sm font-semibold">Audit log</h4>
        <p className="mt-1 rounded-lg bg-line/40 p-2.5 text-sm">{WHY[skill.status]}</p>
        <h4 className="mt-4 text-sm font-semibold">Proof on your profile</h4>
        {skill.support.length ? (
          <ul className="mt-2 space-y-2 text-sm">
            {skill.support.map((x, i) => (
              <li key={i} className="rounded-lg border border-line p-2.5">
                <Badge>{x.type}</Badge> <span className="ml-1">{x.label}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-claim">Nothing supports this yet. A claim without proof is never shown as verified.</p>
        )}
        {skill.status !== "verified" && (
          <div className="mt-6 space-y-2 rounded-lg bg-line/40 p-3 text-sm">
            <p className="font-medium">Verify {skill.name}</p>
            <p className="text-claim">Take the {skill.name} skill test (10 questions) and score 80% or more. You also get a badge. No project is needed.</p>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="seal">
                <Link href={`/student/skills?skill=${encodeURIComponent(skill.name)}`}>Take the {skill.name} test</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href={edit(4)}>Add a project</Link>
              </Button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}

function ProfileTiles({ p, roadmap }: { p: ProfileView; roadmap: React.ReactNode }) {
  const [preview, setPreview] = useState(false);
  const toast = useToast();
  const share = useMutation({
    mutationFn: () => api<{ token: string }>("/me/share", { body: {} }),
    onSuccess: async (r) => {
      const url = `${window.location.origin}/p/${r.token}`;
      try {
        await navigator.clipboard.writeText(url);
        toast("Proof link copied", "success");
      } catch {
        window.prompt("Copy your proof link", url);
      }
    },
  });
  const [openSkillName, setOpenSkill] = useState<string | null>(null);
  const open = p.skills.find((s) => s.name === openSkillName) ?? null;
  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <Tile title="My profile" step={1} label="Edit details and target role" className="lg:col-span-5">
        <p className="text-lg font-semibold">{p.user.name}</p>
        <p className="text-sm text-claim">
          {p.user.branch} · class of {p.user.gradYear}
        </p>
        <p className="mt-2 text-sm">
          {p.user.academics.confirmed ? (
            <Badge tone="green">CGPA {p.user.academics.confirmed.cgpa} confirmed</Badge>
          ) : (
            <Badge>Academics not confirmed yet</Badge>
          )}
        </p>
        <div className="mt-4" aria-label={`${p.readiness.percent}% ready for ${p.user.targetRole}`}>
          <div className="flex items-baseline justify-between text-sm">
            <span className="font-medium">{p.user.targetRole} readiness</span>
            <b>{p.readiness.percent}%</b>
          </div>
          <div className="mt-1 h-2 rounded-full bg-line">
            <div className="h-2 rounded-full bg-seal" style={{ width: `${p.readiness.percent}%` }} />
          </div>
          <p className="mt-1 text-xs text-claim">
            {p.readiness.verified} of {p.readiness.total} core skills verified.
          </p>
          {p.readiness.next && (
            <Button asChild variant="seal" className="mt-2">
              <Link href={`/student/skills?skill=${encodeURIComponent(p.readiness.next)}`}>Verify {p.readiness.next}</Link>
            </Button>
          )}
        </div>
        <div className="mt-3">
          <Button variant="outline" disabled={share.isPending} onClick={() => share.mutate()}>
            {share.isPending ? "Creating link..." : "Copy proof link"}
          </Button>
          <p className="mt-1 text-xs text-claim">A public page with only your Verified skills and their proof. Valid for 30 days.</p>
        </div>
        <div className="mt-auto grid grid-cols-3 gap-2 pt-4">
          <Num n={p.skills.length} label="Skills" />
          <Num n={p.projects.length} label="Projects" />
          <Num n={p.achievements.length} label="Awards" />
        </div>
      </Tile>

      <div className="lg:col-span-7">{roadmap}</div>

      <Tile title="Technical skills" step={3} label="Edit skills" className="lg:col-span-7">
        {p.skills.length === 0 ? (
          <Empty>
            No skills yet. <Link className="underline" href={edit(3)}>Add your first skill</Link>
          </Empty>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-claim">
              <b className="text-ink">{p.skills.filter((s) => s.status === "verified").length}</b> verified ·{" "}
              <b className="text-ink">{p.skills.filter((s) => s.status === "evidence_linked").length}</b> in progress ·{" "}
              <b className="text-ink">{p.skills.filter((s) => s.status === "self_declared").length}</b> unverified. Select a skill to see its audit log.
            </p>
            {GROUPS.map((g) => {
              const items = p.skills.filter((s) => s.category === g.key);
              if (!items.length) return null;
              return (
                <div key={g.key}>
                  <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-claim">{g.label}</p>
                  <ul className="flex flex-wrap gap-2">
                    {items.map((s) => (
                      <li key={s.name}>
                        <button
                          type="button"
                          onClick={() => setOpenSkill(s.name)}
                          className="flex items-center gap-2 rounded-lg border border-line bg-white px-2.5 py-1.5 text-sm hover:border-ink/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                        >
                          <i aria-hidden className={`h-2 w-2 rounded-full ${DOT[s.status]}`} />
                          <span className="font-medium">{s.name}</span>
                          <span className="sr-only">{LABEL[s.status]}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
        {open && <SkillDrawer skill={open} onClose={() => setOpenSkill(null)} />}
      </Tile>

      <div className="grid gap-4 lg:col-span-5">
        <Tile title="Resume" step={2} label="Edit resume">
          {p.resume ? (
            <div className="text-sm">
              <p className="truncate font-medium">{p.resume.filename}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => setPreview((v) => !v)}>
                  {preview ? "Hide preview" : "Preview"}
                </Button>
                <Button asChild variant="outline">
                  <a href={`${API_URL}/me/resume/file?download=1`}>Download</a>
                </Button>
              </div>
              {preview && <iframe title="Resume preview" src={`${API_URL}/me/resume/file#view=FitH`} className="mt-3 h-96 w-full rounded-lg border border-line" />}
            </div>
          ) : (
            <Empty>
              No resume yet. <Link className="underline" href={edit(2)}>Upload your resume</Link>
            </Empty>
          )}
        </Tile>
        <Tile title="Achievements" step={5} label="Edit achievements">
          {p.achievements.length === 0 ? (
            <Empty>
              No achievements yet. <Link className="underline" href={edit(5)}>Add an achievement</Link>
            </Empty>
          ) : (
            <ul className="space-y-2 text-sm">
              {p.achievements.map((a) => (
                <li key={a.id} className="rounded-lg border border-line p-2.5">
                  <b>{a.title}</b> <Badge>{a.kind}</Badge>
                  <p className="text-xs text-claim">{[a.organization, a.date].filter(Boolean).join(" · ")}</p>
                </li>
              ))}
            </ul>
          )}
        </Tile>
      </div>

      <Tile title="Projects and GitHub repositories" step={4} label="Edit projects" className="lg:col-span-12">
        {p.projects.length === 0 ? (
          <Empty>
            No projects yet. <Link className="underline" href={edit(4)}>Add your first project</Link>
          </Empty>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {p.projects.map((pr) => (
              <li key={pr.id} className="flex flex-col rounded-lg border border-line p-3 text-sm">
                <p className="font-medium">
                  {pr.title} {pr.repo && <Badge>GitHub</Badge>}
                </p>
                <p className="mt-1 line-clamp-3 text-claim">{pr.contribution || pr.description || "Add what you personally did."}</p>
                {pr.skills.length > 0 && (
                  <p className="mt-2 flex flex-wrap gap-1">
                    {pr.skills.map((s) => (
                      <Badge key={s} tone="blue">
                        {s}
                      </Badge>
                    ))}
                  </p>
                )}
                {(pr.repo || pr.link) && (
                  <a className="mt-auto block truncate pt-2 text-xs underline" href={pr.repo ? pr.repo.url : pr.link} target="_blank" rel="noreferrer">
                    {pr.repo ? pr.repo.fullName : pr.link}
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </Tile>
    </div>
  );
}

function RoadmapCard({ r, profile }: { r: RoadmapView | null; profile: ProfileView }) {
  const qc = useQueryClient();
  const regenerate = useMutation({
    mutationFn: () => api("/me/roadmap/generate", { body: {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["roadmap"] }),
  });
  if (!r || r.status === "failed") {
    return (
      <Card id="roadmap" className="h-full">
        <CardHeader>
          <CardTitle>My roadmap</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>{r?.status === "failed" ? "Your last attempt to build a roadmap did not work." : "You do not have a roadmap yet."} Your profile is saved.</p>
          {r?.error && <p className="rounded-lg bg-alarm-soft p-2 text-alarm">{r.error}</p>}
          {regenerate.isPending ? (
            <Loader title="Building your roadmap..." sub="This can take up to a minute." />
          ) : (
            <Button variant="seal" onClick={() => regenerate.mutate()}>
              {r ? "Try again" : `Build my ${profile.user.targetRole} roadmap`}
            </Button>
          )}
        </CardContent>
      </Card>
    );
  }
  const next = r.milestones.find((m) => m.id === r.currentMilestoneId) ?? null;
  return (
    <Card id="roadmap" className="h-full">
      <CardHeader>
        <CardTitle>My roadmap: {r.targetRole}</CardTitle>
        <div className="mt-2" aria-label={`${r.progress.done} of ${r.progress.total} steps done`}>
          <div className="h-2 rounded-full bg-line">
            <div className="h-2 rounded-full bg-seal" style={{ width: `${r.progress.percent}%` }} />
          </div>
          <p className="mt-1 text-xs text-claim">
            {r.progress.done} of {r.progress.total} steps done ({r.progress.percent}%). Saved {fmtDate(r.generatedAt)}.
          </p>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {r.updateAvailable && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-lapse-soft p-3 text-lapse">
            <span>Your profile, target role or practice results changed. Update the roadmap? Finished steps for the same skills are kept.</span>
            <Button variant="outline" disabled={regenerate.isPending} onClick={() => regenerate.mutate()}>
              Update roadmap
            </Button>
          </div>
        )}
        {regenerate.isPending && <Loader title="Updating your roadmap..." sub="This can take up to a minute." />}
        {next && (
          <p>
            <b>Next step:</b> {next.skill}. {next.task.title}
          </p>
        )}
        <Button asChild variant="seal">
          <Link href="/student/roadmap">Open my roadmap</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

export default function StudentHome() {
  const profile = useProfile();
  const roadmap = useQuery({ queryKey: ["roadmap"], queryFn: () => api<{ roadmap: RoadmapView | null }>("/me/roadmap") });
  const interviews = useQuery({ queryKey: ["interviews"], queryFn: () => api<{ interviews: Array<{ id: string; start: string; company: string; roleTitle: string }> }>("/me/interviews") });
  const qc = useQueryClient();
  const build = useMutation({ mutationFn: () => api("/me/roadmap/generate", { body: {} }), onSuccess: () => qc.invalidateQueries({ queryKey: ["roadmap"] }) });

  if (!profile.data || roadmap.isLoading) return <Loading />;
  const p = profile.data;
  const r = roadmap.data?.roadmap ?? null;
  const next = r?.status === "ready" ? r.milestones.find((m) => m.id === r.currentMilestoneId) : null;
  const upcoming = interviews.data?.interviews.find((i) => new Date(i.start) > new Date());

  let action: { text: string; cta: string; href?: string; onClick?: () => void } | null = null;
  if (!r || r.status === "failed") action = { text: "Build your personal roadmap from your saved profile.", cta: build.isPending ? "Building..." : "Build my roadmap", onClick: () => build.mutate() };
  else if (next) action = { text: `Continue your ${next.skill} practice task: ${next.task.title}`, cta: "Open my roadmap", href: "/student/roadmap" };
  else action = { text: "You finished every roadmap task. Take a skill test to verify your next skill and earn a badge.", cta: "Take a skill test", href: "/student/skills" };

  return (
    <>
      <header className="space-y-3">
        <div>
          <h1 className="text-3xl font-semibold leading-tight">Hi {p.user.name.split(" ")[0]}</h1>
          <p className="text-sm text-claim">
            Target role: <b className="text-ink">{p.user.targetRole}</b> ·{" "}
            <Link href={edit(1)} className="underline">
              change
            </Link>
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-ink p-4 text-white">
          <div>
            <p className="text-xs uppercase tracking-wide text-white/60">Your next action</p>
            <p className="mt-0.5 font-medium">{action.text}</p>
          </div>
          {action.href ? (
            <Button asChild variant="seal">
              {action.href.startsWith("#") ? <a href={action.href}>{action.cta}</a> : <Link href={action.href}>{action.cta}</Link>}
            </Button>
          ) : (
            <Button variant="seal" disabled={build.isPending} onClick={action.onClick}>
              {action.cta}
            </Button>
          )}
        </div>
        {upcoming && (
          <p className="rounded-lg border border-evid/30 bg-evid-soft p-3 text-sm text-evid">
            Upcoming interview with <b>{upcoming.company}</b> ({upcoming.roleTitle}) on {fmtDate(upcoming.start)}.{" "}
            <Link href="/student/drives" className="underline">
              See details
            </Link>
          </p>
        )}
      </header>

      <ProfileTiles p={p} roadmap={<RoadmapCard r={r} profile={p} />} />
    </>
  );
}
