import Link from "next/link";
import { ArrowUpRight, BadgeCheck, CalendarClock, Check, FileText, Fingerprint, Mic, ShieldCheck, Sparkles, Users } from "lucide-react";
import { SealMark } from "@/components/shared/SealMark";
import { AuthCta } from "@/features/landing/AuthCta";

/* ---------- small building blocks ---------- */

function Eyebrow({ children, dark }: { children: React.ReactNode; dark?: boolean }) {
  return <p className={`metric text-xs uppercase tracking-[0.18em] ${dark ? "text-white/50" : "text-muted-foreground"}`}>{children}</p>;
}

function MatchRing({ percent }: { percent: number }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative size-24 shrink-0">
      <svg viewBox="0 0 80 80" className="size-full -rotate-90">
        <circle cx="40" cy="40" r={r} fill="none" strokeWidth="6" className="stroke-white/10" />
        <circle cx="40" cy="40" r={r} fill="none" strokeWidth="6" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - percent / 100)} className="stroke-verified" style={{ stroke: "hsl(var(--verified-fg))" }} />
      </svg>
      <span className="metric absolute inset-0 flex items-center justify-center text-2xl font-medium text-white">{percent}</span>
    </div>
  );
}

/** The product, drawn from the same tokens as the product: a skill profile and a shortlist, no screenshots to go stale. */
function HeroPreview() {
  const skills: Array<[string, number, string, string]> = [
    ["Node.js", 100, "bg-verified", "Verified"],
    ["PostgreSQL", 100, "bg-verified", "Verified"],
    ["React", 62, "bg-project", "Project-backed"],
    ["Docker", 28, "bg-unverified", "Claimed"],
  ];
  return (
    <div className="relative mx-auto w-full max-w-xl" aria-hidden="true">
      <div className="absolute -inset-6 rounded-[2rem] bg-primary/25 blur-3xl" />
      <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04] shadow-2xl backdrop-blur">
        <div className="flex items-center gap-2 border-b border-white/10 px-4 py-2.5">
          <span className="size-2.5 rounded-full bg-white/20" />
          <span className="size-2.5 rounded-full bg-white/20" />
          <span className="size-2.5 rounded-full bg-white/20" />
          <span className="metric ml-3 text-[11px] text-white/45">praman / skill profile</span>
        </div>
        <div className="grid gap-5 p-5 sm:grid-cols-[auto_1fr] sm:items-center">
          <div className="flex items-center gap-4 sm:flex-col sm:items-start">
            <MatchRing percent={84} />
            <div>
              <p className="text-xs text-white/50">Role match</p>
              <p className="font-medium text-white">Backend Developer</p>
            </div>
          </div>
          <ul className="space-y-3.5">
            {skills.map(([name, w, tone, label]) => (
              <li key={name}>
                <div className="mb-1.5 flex items-center justify-between text-sm">
                  <span className="font-medium text-white">{name}</span>
                  <span className="metric text-[11px] text-white/50">{label}</span>
                </div>
                <div className="h-1.5 rounded-full bg-white/10">
                  <div className={`h-full rounded-full ${tone}`} style={{ width: `${w}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="mx-5 mb-5 flex items-start gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-3">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-verified-fg" style={{ color: "hsl(var(--verified-fg))" }} />
          <p className="text-xs leading-relaxed text-white/60">
            <span className="font-medium text-white">Skill test passed at 90%.</span> Valid for a year. Resume mentions and AI guesses never count as proof.
          </p>
        </div>
      </div>

      <div className="absolute -bottom-8 -left-3 hidden w-60 rounded-xl border border-white/10 bg-sidebar-accent p-3.5 shadow-2xl sm:block">
        <p className="metric text-[10px] uppercase tracking-widest text-white/45">Shortlist</p>
        <div className="mt-2 grid grid-cols-3 gap-2 text-center">
          {[
            ["12", "Auto", "text-verified-fg"],
            ["5", "Review", "text-progress-fg"],
            ["9", "Below", "text-white/50"],
          ].map(([n, l, c]) => (
            <div key={l} className="rounded-lg bg-white/[0.05] py-2">
              <p className={`metric text-xl font-medium ${c}`} style={c === "text-verified-fg" ? { color: "hsl(var(--verified-fg))" } : c === "text-progress-fg" ? { color: "hsl(var(--progress-fg))" } : undefined}>
                {n}
              </p>
              <p className="text-[10px] text-white/45">{l}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------- bento tiles ---------- */

function Tile({ className = "", children }: { className?: string; children: React.ReactNode }) {
  return <div className={`group relative overflow-hidden rounded-2xl border bg-card p-6 transition-colors hover:border-foreground/25 ${className}`}>{children}</div>;
}
function TileIcon({ icon: Icon, dark }: { icon: typeof Sparkles; dark?: boolean }) {
  return (
    <span className={`flex size-9 items-center justify-center rounded-lg ${dark ? "bg-white/10 text-white" : "bg-primary-soft text-primary"}`}>
      <Icon className="size-[18px]" />
    </span>
  );
}

function LadderTile() {
  const tiers = [
    { name: "Claimed", bar: "bg-unverified", chip: "bg-unverified-soft text-unverified-fg", skills: ["Docker", "Kubernetes"], text: "Listed on the profile. Nothing backs it." },
    { name: "Project-backed", bar: "bg-project", chip: "bg-project-soft text-project-fg", skills: ["React", "Express"], text: "A real GitHub project or roadmap proof supports it." },
    { name: "Verified", bar: "bg-verified", chip: "bg-verified-soft text-verified-fg", skills: ["Node.js", "SQL"], text: "A scored test passed, or an officer confirmed it." },
  ];
  return (
    <Tile className="md:col-span-4">
      <TileIcon icon={BadgeCheck} />
      <h3 className="mt-5 text-xl font-semibold tracking-tight">Every skill carries its proof</h3>
      <p className="mt-1.5 max-w-lg text-sm text-muted-foreground">Three tiers worked out from evidence each time, never typed in. Proof lasts a year, then it has to be earned again.</p>
      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        {tiers.map((t, i) => (
          <div key={t.name} className="rounded-xl border bg-surface p-4">
            <div className="flex gap-1" aria-hidden="true">
              {[0, 1, 2].map((k) => (
                <span key={k} className={`h-1 flex-1 rounded-full ${k <= i ? t.bar : "bg-border"}`} />
              ))}
            </div>
            <p className="mt-3 text-sm font-medium">{t.name}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t.text}</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {t.skills.map((s) => (
                <span key={s} className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${t.chip}`}>
                  {s}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Tile>
  );
}

function MockTile() {
  const rounds = [
    ["01", "Aptitude", "Scored from an answer key"],
    ["02", "Machine coding", "Your code runs against real tests"],
    ["03", "Voice interview", "A live conversation, scored on your own words"],
  ];
  return (
    <div className="relative overflow-hidden rounded-2xl border border-sidebar-border bg-sidebar p-6 text-sidebar-foreground md:col-span-2">
      <div className="absolute -right-16 -top-16 size-48 rounded-full bg-primary/30 blur-3xl" />
      <TileIcon icon={Mic} dark />
      <h3 className="relative mt-5 text-xl font-semibold tracking-tight text-white">Three rounds. One honest report.</h3>
      <ol className="relative mt-5 space-y-2.5">
        {rounds.map(([n, t, d]) => (
          <li key={n} className="flex gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-3">
            <span className="metric text-xs text-white/40">{n}</span>
            <span>
              <span className="block text-sm font-medium text-white">{t}</span>
              <span className="block text-xs text-sidebar-muted">{d}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function ShortlistTile() {
  const rows: Array<[string, string, string, string]> = [
    ["A. Verma", "92", "bg-verified", "Auto"],
    ["R. Iyer", "88", "bg-verified", "Auto"],
    ["S. Khan", "67", "bg-progress", "Review"],
  ];
  return (
    <Tile className="md:col-span-2">
      <TileIcon icon={Users} />
      <h3 className="mt-5 text-lg font-semibold tracking-tight">Shortlists you can defend</h3>
      <p className="mt-1 text-sm text-muted-foreground">Applicants sorted by verified match. Approve with a review step, every line traceable.</p>
      <ul className="mt-4 divide-y rounded-xl border bg-surface text-sm" aria-hidden="true">
        {rows.map(([n, s, c, b]) => (
          <li key={n} className="flex items-center gap-2.5 px-3 py-2">
            <i className={`size-2 rounded-full ${c}`} />
            <span className="flex-1 font-medium">{n}</span>
            <span className="metric text-xs text-muted-foreground">{b}</span>
            <span className="metric w-8 text-right font-medium">{s}%</span>
          </li>
        ))}
      </ul>
    </Tile>
  );
}

function CalendarTile() {
  return (
    <Tile className="md:col-span-2">
      <TileIcon icon={CalendarClock} />
      <h3 className="mt-5 text-lg font-semibold tracking-tight">Interviews land in the calendar</h3>
      <p className="mt-1 text-sm text-muted-foreground">Conflict-checked slots, a join link and a calendar invite with reminders.</p>
      <div className="mt-4 rounded-xl border bg-surface p-3" aria-hidden="true">
        <div className="flex items-center justify-between">
          <div>
            <p className="metric text-[11px] text-muted-foreground">TUE 14:30</p>
            <p className="text-sm font-medium">Interview, Acme Corp</p>
          </div>
          <span className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground">Join</span>
        </div>
        <div className="mt-3 flex gap-1">
          {Array.from({ length: 14 }).map((_, i) => (
            <span key={i} className={`h-5 flex-1 rounded-sm ${i === 8 ? "bg-primary" : i === 3 || i === 11 ? "bg-primary/30" : "bg-border"}`} />
          ))}
        </div>
      </div>
    </Tile>
  );
}

function AuditTile() {
  const lines = ["application.created  7f3a…c1", "decision.recorded    b94e…20", "shortlist.approved   e0d1…8a"];
  return (
    <Tile className="md:col-span-2">
      <TileIcon icon={Fingerprint} />
      <h3 className="mt-5 text-lg font-semibold tracking-tight">A log nobody can quietly edit</h3>
      <p className="mt-1 text-sm text-muted-foreground">Each decision is stored with the inputs it used, in a hash-chained audit trail.</p>
      <pre className="metric mt-4 overflow-hidden rounded-xl border bg-surface p-3 text-[11px] leading-6 text-muted-foreground" aria-hidden="true">
        {lines.join("\n")}
      </pre>
    </Tile>
  );
}

function CohortTile() {
  const bars: Array<[string, number, number, number]> = [
    ["System design", 22, 31, 47],
    ["SQL", 58, 24, 18],
    ["React", 41, 36, 23],
    ["Docker", 12, 19, 69],
  ];
  return (
    <Tile className="md:col-span-3">
      <TileIcon icon={Sparkles} />
      <h3 className="mt-5 text-xl font-semibold tracking-tight">See the gaps before the drive does</h3>
      <p className="mt-1.5 max-w-md text-sm text-muted-foreground">Which in-demand skills each branch can actually prove, so workshops go where they matter.</p>
      <ul className="mt-5 space-y-3" aria-hidden="true">
        {bars.map(([n, v, p, m]) => (
          <li key={n}>
            <div className="mb-1 flex justify-between text-xs">
              <span className="font-medium">{n}</span>
              <span className="metric text-muted-foreground">{v}% proven</span>
            </div>
            <div className="flex h-2 overflow-hidden rounded-full bg-border">
              <div className="bg-verified" style={{ width: `${v}%` }} />
              <div className="bg-project" style={{ width: `${p}%` }} />
              <div className="bg-unverified/60" style={{ width: `${m}%` }} />
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[11px] text-muted-foreground">Illustrative example.</p>
    </Tile>
  );
}

function TrustTile() {
  const items = [
    "Eligibility uses only academics an officer confirmed.",
    "Resume mentions, repo languages and AI guesses never verify a skill.",
    "Every college sees only its own students, drives and records.",
    "The interviewer follows a fixed state machine, not the model.",
  ];
  return (
    <Tile className="md:col-span-3">
      <TileIcon icon={ShieldCheck} />
      <h3 className="mt-5 text-xl font-semibold tracking-tight">Rules the code enforces</h3>
      <ul className="mt-4 space-y-3 text-sm">
        {items.map((t) => (
          <li key={t} className="flex gap-3">
            <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-verified-soft text-verified-fg">
              <Check className="size-3" />
            </span>
            <span className="text-muted-foreground">{t}</span>
          </li>
        ))}
      </ul>
    </Tile>
  );
}

const STEPS = [
  ["01", "Build a profile", "Seven short steps. Link GitHub and import your own repositories."],
  ["02", "Prove your skills", "Timed tests, project proof, or an officer sign-off. Proof counts for a year."],
  ["03", "See drives you fit", "A match score, what is missing, and a short qualifier that can unlock it."],
  ["04", "Interview and get placed", "Practise with the mock interview, join the real one from your calendar."],
];

const FACTS = [
  ["3", "proof tiers"],
  ["365", "days a proof lasts"],
  ["3", "mock interview rounds"],
  ["0", "skills verified by AI"],
];

export function LandingPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* ===== Hero: always dark, high contrast ===== */}
      <section className="relative overflow-hidden bg-sidebar text-sidebar-foreground">
        <div className="bg-grid-dark pointer-events-none absolute inset-0" />
        <div className="pointer-events-none absolute left-1/2 top-0 h-72 w-[48rem] -translate-x-1/2 rounded-full bg-primary/20 blur-3xl" />

        <header className="relative z-10">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
            <Link href="/" className="flex items-center gap-2.5">
              <SealMark className="size-7 text-white" />
              <span className="text-lg font-semibold tracking-tight text-white">Praman</span>
            </Link>
            <nav className="hidden items-center gap-7 text-sm text-white/60 md:flex" aria-label="Sections">
              <a href="#product" className="transition-colors hover:text-white">Product</a>
              <a href="#how" className="transition-colors hover:text-white">How it works</a>
              <a href="#trust" className="transition-colors hover:text-white">Trust</a>
            </nav>
            <AuthCta variant="nav" tone="dark" />
          </div>
        </header>

        <div className="relative z-10 mx-auto grid max-w-6xl items-center gap-14 px-5 pb-28 pt-14 md:grid-cols-[1.1fr_1fr] md:pt-20 lg:pb-32">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.05] px-3 py-1 text-xs text-white/70">
              <span className="size-1.5 rounded-full bg-verified" style={{ background: "hsl(var(--verified-fg))" }} /> Campus placements, run on evidence
            </p>
            <h1 className="mt-6 text-5xl font-semibold leading-[1.02] tracking-[-0.035em] text-white sm:text-6xl lg:text-7xl">
              Skills you can
              <br />
              <span className="italic text-white/50">prove.</span> Drives
              <br />
              you actually fit.
            </h1>
            <p className="mt-7 max-w-lg text-base leading-relaxed text-white/60 sm:text-lg">
              A verified skill profile for every student. Shortlists, interviews and placement reports for every officer, all from records they can trust.
            </p>
            <div className="mt-9">
              <AuthCta variant="hero" tone="dark" />
            </div>
          </div>
          <HeroPreview />
        </div>

        <div className="relative z-10 border-t border-white/10">
          <dl className="mx-auto grid max-w-6xl grid-cols-2 gap-px px-5 sm:grid-cols-4">
            {FACTS.map(([n, l]) => (
              <div key={l} className="py-6 sm:px-6 sm:first:pl-0">
                <dt className="sr-only">{l}</dt>
                <dd>
                  <span className="metric text-3xl font-medium tracking-tight text-white">{n}</span>
                  <span className="ml-2 text-sm text-white/45">{l}</span>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* ===== Bento ===== */}
      <section id="product" className="mx-auto max-w-6xl px-5 py-24">
        <Eyebrow>The product</Eyebrow>
        <h2 className="mt-3 max-w-2xl text-3xl font-semibold tracking-tight sm:text-4xl">One platform for the student, the officer and the placement season.</h2>
        <div className="mt-12 grid gap-4 md:grid-cols-6">
          <LadderTile />
          <MockTile />
          <ShortlistTile />
          <CalendarTile />
          <AuditTile />
          <CohortTile />
          <TrustTile />
        </div>
      </section>

      {/* ===== Workflow strip ===== */}
      <section id="how" className="border-y bg-surface">
        <div className="mx-auto max-w-6xl px-5 py-20">
          <Eyebrow>How it works</Eyebrow>
          <h2 className="mt-3 max-w-xl text-3xl font-semibold tracking-tight">From a list of claims to a placement.</h2>
          <ol className="mt-12 grid gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map(([n, t, d]) => (
              <li key={n} className="bg-card p-6">
                <span className="metric text-sm text-primary">{n}</span>
                <h3 className="mt-6 text-base font-semibold">{t}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ===== For officers ===== */}
      <section id="trust" className="mx-auto max-w-6xl px-5 py-24">
        <div className="grid items-center gap-10 md:grid-cols-2">
          <div>
            <Eyebrow>For placement officers</Eyebrow>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight">Publish from a pasted JD. Report with real numbers.</h2>
            <p className="mt-4 text-muted-foreground">Paste the job description, review the extracted rules, publish. Record offers and watch placed counts and LPA fill your reports, ready to export.</p>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2">
            {[
              [FileText, "Placement reports", "Placed, package and all students, exportable."],
              [Users, "Sign-offs and appeals", "One queue, evidence in front of you."],
              [CalendarClock, "Interview scheduling", "No clashes for students or interviewers."],
              [Sparkles, "Cohort analytics", "Funnel, branch outcomes and skill gaps."],
            ].map(([Icon, t, d]) => {
              const I = Icon as typeof FileText;
              return (
                <li key={t as string} className="rounded-xl border bg-card p-4">
                  <I className="size-4 text-primary" />
                  <p className="mt-3 text-sm font-medium">{t as string}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{d as string}</p>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* ===== CTA ===== */}
      <section className="mx-auto max-w-6xl px-5 pb-24">
        <div className="relative overflow-hidden rounded-3xl bg-sidebar px-6 py-16 text-center sm:px-12">
          <div className="bg-grid-dark pointer-events-none absolute inset-0" />
          <div className="pointer-events-none absolute left-1/2 top-0 h-48 w-96 -translate-x-1/2 rounded-full bg-primary/30 blur-3xl" />
          <h2 className="relative mx-auto max-w-2xl text-3xl font-semibold tracking-tight text-white sm:text-5xl">A placement season you can defend.</h2>
          <p className="relative mx-auto mt-4 max-w-md text-white/60">Students sign up in a minute. Officers sign in with the account their college created.</p>
          <div className="relative mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/login?mode=register" className="inline-flex h-11 items-center gap-2 rounded-lg bg-white px-6 text-sm font-medium text-sidebar transition-colors hover:bg-white/90">
              Create student account <ArrowUpRight className="size-4" />
            </Link>
            <Link href="/login" className="inline-flex h-11 items-center rounded-lg border border-white/25 px-6 text-sm font-medium text-white transition-colors hover:bg-white/10">
              Sign in
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-xs text-muted-foreground">
          <span className="flex items-center gap-2">
            <SealMark className="size-5" /> Praman
          </span>
          <span>Verified skills for campus placements.</span>
        </div>
      </footer>
    </div>
  );
}
