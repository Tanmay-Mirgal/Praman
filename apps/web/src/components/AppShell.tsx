"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Me } from "@/lib/api";
import { Button, Loading, PageHeader } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export const SYNTHETIC_BANNER = "Synthetic data. Fairness numbers are illustrative.";

export function Banner() {
  return <div className="bg-lapse-soft px-4 py-1.5 text-center text-xs font-medium text-lapse">{SYNTHETIC_BANNER}</div>;
}

/** The mark: a seal with a check, the product in one shape. */
export function SealMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <circle cx="16" cy="16" r="14" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="16" cy="16" r="10" fill="#0B7A5B" />
      <path d="M11 16.5l3.4 3.4L21.5 12.5" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const NAV: Record<Me["user"]["role"], Array<[string, string]>> = {
  student: [
    ["/student", "My skills"],
    ["/student/drives", "Drives"],
    ["/student/mock", "Mock drive"],
    ["/student/gap", "Skill gap"],
    ["/student/privacy", "Privacy"],
  ],
  officer: [
    ["/officer", "Overview"],
    ["/officer/rules", "Rules"],
    ["/officer/drives", "Drives"],
    ["/officer/mail", "Company mail"],
    ["/officer/approvals", "Approvals"],
    ["/officer/appeals", "Appeals"],
    ["/officer/mock", "Mock drive"],
    ["/officer/predict", "At-risk forecast"],
    ["/officer/jd", "JD profiler"],
    ["/officer/reports", "Reports"],
    ["/officer/audit", "Audit log"],
  ],
  mentor: [["/mentor", "Mentor desk"]],
  recruiter: [["/recruiter", "Find talent"]],
};

const PAGE_META: Record<string, [string, string]> = {
  "/student": ["Your skills", "Link evidence from your own GitHub repos, defend it, and get it verified."],
  "/student/drives": ["Placement drives", "Whether you are eligible for each drive, and exactly which rule decided it."],
  "/student/mock": ["Mock drive", "Practice aptitude, coding and an AI interview. Every student gets different questions."],
  "/officer/mail": ["Company mail", "Invite companies in bulk (simulated), read their replies and turn proposed dates into drives."],
  "/officer/predict": ["At-risk forecast", "A transparent model suggests who may need support. You decide."],
  "/officer/mock": ["Mock drive", "Curate the question bank and see where students lose marks."],
  "/student/gap": ["Skill gap", "Pick a target role to see which verified skills you still need."],
  "/student/privacy": ["Privacy and consent", "What Praman can read from GitHub, and how to delete it."],
  "/officer": ["Placement overview", "Where your cohort stands on verified skills and drives."],
  "/officer/rules": ["Eligibility rules", "Draft a change, see who it affects and the fairness impact, then publish a new version."],
  "/officer/drives": ["Drives", "Schedule drives. Each one uses the active rule set."],
  "/officer/approvals": ["Approvals", "Vivas and attestations waiting for a human decision."],
  "/officer/appeals": ["Appeals", "Students contesting a not-eligible decision."],
  "/officer/jd": ["JD profiler", "Turn a job description into catalog skills, then approve the extraction."],
  "/officer/reports": ["Reports", "Placement outcomes in one click, ready for NAAC and NIRF style reviews."],
  "/officer/audit": ["Audit log", "Every state change is hash-chained. Verify the chain, or break it on purpose for the demo."],
  "/mentor": ["Mentor desk", "Attest skills you have seen first-hand, and review pending viva results."],
  "/recruiter": ["Find verified talent", "Search by skill. Only verified skills with evidence appear here."],
};

function metaFor(path: string): [string, string] | undefined {
  if (path.startsWith("/student/viva")) return ["Defend your repo", "Answer questions about code you wrote. Each grade quotes the exact lines it relies on."];
  return PAGE_META[path];
}

export function AppShell({ role, children }: { role: Me["user"]["role"]; children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/auth/me") });

  useEffect(() => {
    if (me.isError) router.replace("/login");
    if (me.data && me.data.user.role !== role) router.replace(`/${me.data.user.role}`);
  }, [me.isError, me.data, role, router]);

  if (!me.data || me.data.user.role !== role) {
    return (
      <>
        <Banner />
        <div className="p-6">
          <Loading />
        </div>
      </>
    );
  }

  const logout = async () => {
    await api("/auth/logout", { method: "POST", body: {} });
    qc.clear();
    router.replace("/login");
  };
  const meta = metaFor(path);

  return (
    <div className="min-h-screen md:grid md:grid-cols-[15rem_1fr]">
      <aside className="bg-ink text-white md:sticky md:top-0 md:flex md:h-screen md:flex-col">
        <div className="flex items-center gap-2.5 px-4 py-3 md:px-5 md:py-5">
          <SealMark className="h-8 w-8 text-white" />
          <span className="font-display text-2xl font-semibold tracking-tight">Praman</span>
        </div>
        <nav aria-label="Main" className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-1 md:flex-col md:gap-0.5 md:overflow-visible md:pb-0">
          {NAV[role].map(([href, label]) => {
            const active = path === href;
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "whitespace-nowrap rounded-lg px-3 py-2 text-sm transition-colors",
                  active ? "bg-white/15 font-medium text-white" : "text-white/70 hover:bg-white/10 hover:text-white",
                )}
              >
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="hidden border-t border-white/10 p-4 md:block">
          <p className="truncate font-medium">{me.data.user.name}</p>
          <p className="text-sm text-white/60">
            {me.data.user.role} at {me.data.tenant?.name ?? "no college"}
          </p>
          <Button variant="outline" className="mt-3 w-full border-white/25 bg-transparent text-white hover:bg-white/10" onClick={logout}>
            Log out
          </Button>
        </div>
      </aside>

      <div className="min-w-0">
        <Banner />
        <div className="flex items-center justify-between gap-2 border-b border-line bg-white px-4 py-2 text-sm md:hidden">
          <span className="truncate">
            {me.data.user.name} ({me.data.user.role}, {me.data.tenant?.name})
          </span>
          <Button variant="outline" onClick={logout}>
            Log out
          </Button>
        </div>
        <main className="mx-auto max-w-5xl space-y-5 p-4 md:p-8">
          {meta && <PageHeader title={meta[0]} hint={meta[1]} />}
          {children}
        </main>
      </div>
    </div>
  );
}
