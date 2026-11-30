import Link from "next/link";
import { BadgeCheck, BarChart3, Briefcase, CalendarClock, FileText, Map, Mic, ShieldCheck, Sparkles, Users } from "lucide-react";
import { SealMark } from "@/components/shared/SealMark";
import { AuthCta } from "@/features/landing/AuthCta";

export const metadata = {
  title: "Praman - verified skills for campus placements",
  description: "Students prove their skills with evidence, officers run drives on verified data. One placement platform for the whole campus.",
};

const LADDER = [
  { name: "Unverified", tone: "bg-unverified", soft: "bg-unverified-soft text-unverified-fg", text: "You listed the skill. Nothing backs it yet." },
  { name: "In Progress", tone: "bg-progress", soft: "bg-progress-soft text-progress-fg", text: "A project, achievement or assessment supports it." },
  { name: "Verified", tone: "bg-verified", soft: "bg-verified-soft text-verified-fg", text: "A scored test meets the bar, or a placement officer confirmed it." },
];

const STUDENT_STEPS = [
  { icon: FileText, title: "Build your profile once", text: "Seven short steps: academics, skills, projects, achievements and your resume. Link GitHub and import your own repositories." },
  { icon: ShieldCheck, title: "Prove what you claim", text: "Take timed skill tests, ask an officer to sign off a project, or earn proof through your roadmap. Proof counts for a year." },
  { icon: Briefcase, title: "See drives you actually fit", text: "Every drive shows your skill match, what is missing and a short qualifier that can unlock it. No guessing, no blind applications." },
];

const OFFICER_FEATURES = [
  { icon: Sparkles, title: "Publish a drive from a pasted JD", text: "Paste the job description, review the extracted skills and rules, publish. Eligibility is computed from your confirmed records." },
  { icon: BadgeCheck, title: "Shortlists you can defend", text: "A proposed shortlist from verified skills, every line traceable to evidence. You approve, students are emailed once." },
  { icon: CalendarClock, title: "Interview scheduling without clashes", text: "Slot suggestions from the recruiter availability, with student and interviewer conflicts checked when you save." },
  { icon: BarChart3, title: "Cohort skill gaps and demand", text: "See which in-demand skills each branch can prove, plan workshops, then measure the gain afterwards." },
  { icon: Users, title: "Sign-offs and appeals in one queue", text: "Review skill confirmations and exception requests with the evidence in front of you, and leave a note for the student." },
  { icon: Map, title: "Analytics for the whole college", text: "Placement funnel, weekly activity, branch outcomes and how well students can prove their skills." },
];

const ROUNDS = [
  ["Round 1", "Aptitude", "Questions tailored to your target role, scored from an answer key."],
  ["Round 2", "Machine coding", "Solve problems in the browser. Your code is run against real tests."],
  ["Round 3", "Voice interview", "A live conversation. Follow-ups are driven by a fixed state machine, not the model."],
];

const GUARANTEES = [
  "Eligibility uses only academics an officer has confirmed, never what a student typed.",
  "Resume mentions, repository languages and AI inference never verify a skill.",
  "Every application and decision is recorded with the inputs it used, in a hash-chained log.",
  "Each college sees only its own students, drives and records.",
];

function ProfilePreview() {
  const rows: Array<[string, number, string, string]> = [
    ["Node.js", 100, "bg-verified", "Verified"],
    ["SQL", 100, "bg-verified", "Verified"],
    ["React", 66, "bg-progress", "In Progress"],
    ["Docker", 33, "bg-unverified", "Unverified"],
  ];
  return (
    <div className="relative" aria-hidden="true">
      <div className="absolute -inset-4 -z-10 rounded-[2rem] bg-gradient-to-br from-primary-soft via-background to-verified-soft" />
      <div className="rounded-2xl border bg-card p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs text-muted-foreground">Example skill profile</p>
            <p className="font-semibold">Backend Developer</p>
          </div>
          <span className="rounded-full bg-verified-soft px-2.5 py-1 text-xs font-medium text-verified-fg">Match 84%</span>
        </div>
        <ul className="mt-5 space-y-4">
          {rows.map(([skill, w, tone, label]) => (
            <li key={skill}>
              <div className="mb-1.5 flex items-center justify-between text-sm">
                <span className="font-medium">{skill}</span>
                <span className="text-xs text-muted-foreground">{label}</span>
              </div>
              <div className="h-2 rounded-full bg-muted">
                <div className={`h-full rounded-full ${tone}`} style={{ width: `${w}%` }} />
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-5 flex items-start gap-3 rounded-xl border bg-background p-3">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-verified" />
          <p className="text-xs leading-relaxed text-muted-foreground">
            <span className="font-medium text-foreground">Skill test passed with 90%.</span> Valid for a year. Resume mentions and AI guesses never count as proof.
          </p>
        </div>
      </div>
    </div>
  );
}

export default function Landing() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Link href="/" className="flex items-center gap-2.5">
            <SealMark className="size-8" />
            <span className="text-lg font-semibold tracking-tight">Praman</span>
          </Link>
          <nav className="hidden items-center gap-7 text-sm text-muted-foreground md:flex" aria-label="Sections">
            <a href="#students" className="transition-colors hover:text-foreground">For students</a>
            <a href="#officers" className="transition-colors hover:text-foreground">For officers</a>
            <a href="#interview" className="transition-colors hover:text-foreground">Mock interview</a>
            <a href="#trust" className="transition-colors hover:text-foreground">How we verify</a>
          </nav>
          <AuthCta variant="nav" />
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-14 md:grid-cols-[1.15fr_1fr] md:pt-24">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-xs font-medium text-muted-foreground">
              <span className="size-1.5 rounded-full bg-verified" /> Campus placements, run on evidence
            </p>
            <h1 className="mt-6 text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl lg:text-6xl">
              Skills you can <span className="text-primary">prove</span>.
              <br />
              Drives you actually fit.
            </h1>
            <p className="mt-6 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              Praman gives every student a verified skill profile and a roadmap built from their own work. Placement officers publish drives, shortlist and schedule interviews on records they can trust.
            </p>
            <div className="mt-9">
              <AuthCta variant="hero" />
            </div>
            <p className="mt-5 text-xs text-muted-foreground">Two roles, one platform: students and placement officers.</p>
          </div>
          <ProfilePreview />
        </section>

        <section id="trust" className="border-y bg-card">
          <div className="mx-auto max-w-6xl px-5 py-16">
            <div className="max-w-2xl">
              <h2 className="text-2xl font-semibold sm:text-3xl">A skill is only as good as its proof</h2>
              <p className="mt-3 text-muted-foreground">
                Every skill sits on one of three levels, worked out from the evidence behind it each time. Nothing is typed in by hand and nothing is decided by an AI model.
              </p>
            </div>
            <div className="mt-10 grid gap-4 md:grid-cols-3">
              {LADDER.map((l, i) => (
                <div key={l.name} className="rounded-xl border bg-background p-5">
                  <div className="flex items-center gap-3">
                    <span className="flex gap-1" aria-hidden="true">
                      {[0, 1, 2].map((k) => (
                        <span key={k} className={`h-1.5 w-5 rounded-full ${k <= i ? l.tone : "bg-muted"}`} />
                      ))}
                    </span>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${l.soft}`}>{l.name}</span>
                  </div>
                  <p className="mt-4 text-sm leading-relaxed text-muted-foreground">{l.text}</p>
                </div>
              ))}
            </div>
            <ul className="mt-8 grid gap-x-8 gap-y-3 text-sm text-muted-foreground sm:grid-cols-2">
              {GUARANTEES.map((g) => (
                <li key={g} className="flex gap-2.5">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-verified" />
                  {g}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="students" className="mx-auto max-w-6xl px-5 py-20">
          <p className="text-sm font-medium text-primary">For students</p>
          <h2 className="mt-2 max-w-2xl text-2xl font-semibold sm:text-3xl">From a list of claims to a profile recruiters can rely on</h2>
          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {STUDENT_STEPS.map((s, i) => (
              <div key={s.title} className="rounded-xl border bg-card p-6">
                <div className="flex items-center justify-between">
                  <span className="flex size-10 items-center justify-center rounded-lg bg-primary-soft text-primary">
                    <s.icon className="size-5" />
                  </span>
                  <span className="metric text-sm text-muted-foreground">0{i + 1}</span>
                </div>
                <h3 className="mt-5 text-base">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{s.text}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="interview" className="border-y bg-sidebar text-sidebar-foreground">
          <div className="mx-auto grid max-w-6xl items-center gap-10 px-5 py-20 md:grid-cols-2">
            <div>
              <p className="text-sm font-medium text-sidebar-muted">AI Mock Interview</p>
              <h2 className="mt-2 text-2xl font-semibold text-white sm:text-3xl">Practise the whole interview before the real one</h2>
              <p className="mt-4 leading-relaxed text-sidebar-muted">
                Three rounds in one sitting: an aptitude test, a machine-coding round that runs your code, and a live voice interview. You get a report that quotes your own answers.
              </p>
              <p className="mt-4 text-sm text-sidebar-muted">Practice only. A mock interview can back a skill with project-level evidence, but it never verifies one and never affects eligibility.</p>
            </div>
            <ol className="space-y-3">
              {ROUNDS.map(([r, t, d]) => (
                <li key={r} className="flex gap-4 rounded-xl border border-sidebar-border bg-sidebar-accent p-4">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-white/10">
                    <Mic className="size-5 text-white" />
                  </span>
                  <div>
                    <p className="text-xs text-sidebar-muted">{r}</p>
                    <p className="font-medium text-white">{t}</p>
                    <p className="mt-0.5 text-sm text-sidebar-muted">{d}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="officers" className="mx-auto max-w-6xl px-5 py-20">
          <p className="text-sm font-medium text-primary">For placement officers</p>
          <h2 className="mt-2 max-w-2xl text-2xl font-semibold sm:text-3xl">Run the whole drive from one place</h2>
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {OFFICER_FEATURES.map((f) => (
              <div key={f.title} className="rounded-xl border bg-card p-6">
                <span className="flex size-10 items-center justify-center rounded-lg bg-primary-soft text-primary">
                  <f.icon className="size-5" />
                </span>
                <h3 className="mt-5 text-base">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 pb-24">
          <div className="rounded-3xl bg-primary px-6 py-14 text-center text-primary-foreground sm:px-12">
            <h2 className="mx-auto max-w-2xl text-2xl font-semibold text-primary-foreground sm:text-4xl">Ready for a placement season you can defend?</h2>
            <p className="mx-auto mt-4 max-w-xl text-primary-foreground/80">Students start with a quick sign-up. Placement officers sign in with the account their college created.</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link href="/login?mode=register" className="inline-flex h-11 items-center rounded-lg bg-white px-6 text-sm font-medium text-primary transition-colors hover:bg-white/90">
                Create student account
              </Link>
              <Link href="/login" className="inline-flex h-11 items-center rounded-lg border border-white/40 px-6 text-sm font-medium text-white transition-colors hover:bg-white/10">
                Sign in
              </Link>
            </div>
          </div>
        </section>
      </main>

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
