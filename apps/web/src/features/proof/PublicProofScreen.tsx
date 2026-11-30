"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, ShieldCheck } from "lucide-react";
import { api } from "@/lib/api";
import { EmptyState } from "@/components/shared/EmptyState";
import { Loading } from "@/components/shared/Loader";
import { SealMark } from "@/components/shared/SealMark";

interface Proof {
  name: string;
  college: string | null;
  branch: string | null;
  gradYear: number | null;
  targetRole: string | null;
  readiness: { percent: number; verified: number; total: number };
  verifiedSkills: Array<{ name: string; category: string; proof: Array<{ type: string; label: string }> }>;
  unverifiedCount: number | null;
  expiresAt: string;
}

/** Recruiter-facing, read-only profile: verified skills only, each with the evidence behind it. No student navigation. */
export function PublicProofScreen() {
  const { token } = useParams<{ token: string }>();
  const q = useQuery({ queryKey: ["public-proof", token], queryFn: () => api<Proof>(`/public/profile/${token}`), retry: false });
  const p = q.data;
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-5">
          <span className="flex items-center gap-2">
            <SealMark className="size-6" />
            <span className="font-semibold tracking-tight">Praman</span>
          </span>
          <span className="metric flex items-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck aria-hidden className="size-3.5" /> Proof-backed profile
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-6 px-5 py-10">
        {q.isLoading && <Loading />}
        {q.isError && <EmptyState compact title="This proof link is invalid, has expired or was turned off. Ask the student for a new one." />}
        {p && (
          <>
            <section className="relative overflow-hidden rounded-2xl border border-sidebar-border bg-sidebar p-6 text-sidebar-foreground md:p-8">
              <div className="bg-grid-dark pointer-events-none absolute inset-0" />
              <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="metric text-xs uppercase tracking-[0.18em] text-white/50">Verified skill profile</p>
                  <h1 className="mt-2 text-3xl font-semibold tracking-tight text-white md:text-4xl">{p.name}</h1>
                  <p className="mt-1.5 text-sm text-sidebar-muted">{[p.college, p.branch, p.gradYear && `class of ${p.gradYear}`].filter(Boolean).join(" · ")}</p>
                  {p.targetRole && <p className="mt-4 inline-block rounded-full border border-white/15 bg-white/[0.05] px-3 py-1 text-xs text-white/80">Target role: {p.targetRole}</p>}
                </div>
                <div className="flex items-center gap-4">
                  <div className="relative size-24 shrink-0" role="img" aria-label={`${p.readiness.percent}% role readiness`}>
                    <svg viewBox="0 0 80 80" className="size-full -rotate-90">
                      <circle cx="40" cy="40" r={r} fill="none" strokeWidth="6" className="stroke-white/10" />
                      <circle cx="40" cy="40" r={r} fill="none" strokeWidth="6" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - p.readiness.percent / 100)} style={{ stroke: "hsl(var(--verified-fg))" }} />
                    </svg>
                    <span className="metric absolute inset-0 flex items-center justify-center text-2xl font-medium text-white">{p.readiness.percent}</span>
                  </div>
                  <p className="text-sm text-sidebar-muted">
                    <span className="metric text-white">{p.readiness.verified}</span> of <span className="metric text-white">{p.readiness.total}</span>
                    <br />
                    core skills verified
                  </p>
                </div>
              </div>
            </section>

            <section aria-labelledby="verified-h">
              <h2 id="verified-h" className="text-lg font-semibold tracking-tight">
                Verified skills <span className="metric text-muted-foreground">{p.verifiedSkills.length}</span>
              </h2>
              {p.verifiedSkills.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">No skill is verified yet.</p>
              ) : (
                <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                  {p.verifiedSkills.map((s) => (
                    <li key={s.name} className="rounded-xl border bg-card p-4">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-medium">{s.name}</p>
                        <span className="flex items-center gap-1 rounded-full bg-verified-soft px-2 py-0.5 text-xs font-medium text-verified-fg">
                          <BadgeCheck aria-hidden className="size-3.5" /> Verified
                        </span>
                      </div>
                      <ul className="mt-3 space-y-1.5 text-xs text-muted-foreground">
                        {s.proof.map((x, i) => (
                          <li key={i} className="flex gap-2">
                            <span className="metric shrink-0 rounded bg-secondary px-1.5 py-0.5 text-[10px] uppercase tracking-wide">{x.type}</span>
                            <span>{x.label}</span>
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <footer className="rounded-xl border bg-surface p-4 text-xs leading-relaxed text-muted-foreground">
              <p className="flex items-start gap-2">
                <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-verified" />
                <span>
                  Only verified skills are shown{p.unverifiedCount === null ? ", chosen by the student" : `. ${p.unverifiedCount} other claimed skill(s) are hidden because nothing proves them yet`}. Each was proven by a scored test, an officer confirmation or an assessment, never by a resume mention or an AI guess. Link valid until{" "}
                  <span className="metric text-foreground">{new Date(p.expiresAt).toLocaleDateString()}</span>.{" "}
                  <Link href="/" className="underline underline-offset-2 hover:text-foreground">
                    About Praman
                  </Link>
                </span>
              </p>
            </footer>
          </>
        )}
      </main>
    </div>
  );
}
