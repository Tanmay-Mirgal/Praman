"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { Loading } from "@/components/shared/Loader";
import { PageHeader } from "@/components/shared/PageHeader";
import { StatCard } from "@/components/shared/StatCard";

interface Analytics {
  generatedAt: string;
  students: { total: number; onboarded: number; placed: number; applied: number; placementRate: number | null };
  drives: { published: number; open: number; drafts: number };
  offers: { total: number; accepted: number; averageCtcLpa: number | null; highestCtcLpa: number | null };
  funnel: Array<{ key: string; label: string; count: number }>;
  weekly: Array<{ weekStart: string; applications: number; shortlisted: number; offers: number }>;
  perDrive: Array<{ id: string; company: string; roleTitle: string; open: boolean; applications: number; shortlisted: number; offers: number; avgMatch: number | null }>;
  byBranch: Array<{ branch: string; students: number; applied: number; placed: number; avgCgpa: number | null; avgVerifiedSkills: number | null }>;
  cgpaBands: { bands: Array<{ label: string; students: number }>; unconfirmed: number };
  skillTiers: { verified: number; project_backed: number; claimed: number; expired: number };
  roadmaps: { withRoadmap: number; averagePercent: number | null };
  reviewQueue: { applicationsAwaiting: number; pendingSignoffs: number; pendingAppeals: number; academicsToConfirm: number };
  email: { sent: number; failed: number; queued: number };
  source: string;
}

const pct = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 100) : 0);
const fmtWeek = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/** A horizontal bar: width is the share of `max`. Colour comes from the semantic status tokens so the page matches the rest of the app. */
function Bar({ value, max, tone = "bg-primary" }: { value: number; max: number; tone?: string }) {
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted" role="presentation">
      <div className={`h-full rounded-full ${tone}`} style={{ width: `${max > 0 ? Math.max(value > 0 ? 3 : 0, (value / max) * 100) : 0}%` }} />
    </div>
  );
}

function Funnel({ rows }: { rows: Analytics["funnel"] }) {
  const top = rows[0]?.count ?? 0;
  return (
    <ul className="space-y-3">
      {rows.map((r, i) => (
        <li key={r.key}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span>{r.label}</span>
            <span className="metric tabular-nums">
              {r.count}
              {i > 0 && top > 0 && <span className="ml-2 text-xs text-muted-foreground">{pct(r.count, top)}% of applied</span>}
            </span>
          </div>
          <Bar value={r.count} max={top} tone={i === 0 ? "bg-progress" : i === rows.length - 1 ? "bg-verified" : "bg-primary"} />
        </li>
      ))}
    </ul>
  );
}

function Weekly({ rows }: { rows: Analytics["weekly"] }) {
  const max = Math.max(1, ...rows.flatMap((r) => [r.applications, r.shortlisted, r.offers]));
  return (
    <div>
      <div className="flex h-44 items-end gap-2 sm:gap-3" role="img" aria-label="Applications, shortlists and offers for each of the last eight weeks">
        {rows.map((r) => (
          <div key={r.weekStart} className="flex h-full flex-1 items-end justify-center gap-0.5">
            {[
              { v: r.applications, tone: "bg-progress", label: "applications" },
              { v: r.shortlisted, tone: "bg-primary", label: "shortlisted" },
              { v: r.offers, tone: "bg-verified", label: "offers" },
            ].map((b) => (
              <div key={b.label} className={`w-full max-w-4 rounded-t ${b.tone}`} style={{ height: `${(b.v / max) * 100}%`, minHeight: b.v > 0 ? 3 : 0 }} title={`${b.v} ${b.label}`} />
            ))}
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-2 sm:gap-3">
        {rows.map((r) => (
          <span key={r.weekStart} className="flex-1 text-center text-[11px] text-muted-foreground">{fmtWeek(r.weekStart)}</span>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
        <Legend tone="bg-progress" label="Applications" />
        <Legend tone="bg-primary" label="Shortlisted" />
        <Legend tone="bg-verified" label="Offers" />
      </div>
    </div>
  );
}

function Legend({ tone, label }: { tone: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`size-2.5 rounded-sm ${tone}`} />
      {label}
    </span>
  );
}

function TierBar({ tiers }: { tiers: Analytics["skillTiers"] }) {
  const parts = [
    { key: "verified", label: "Verified", n: tiers.verified, tone: "bg-verified" },
    { key: "project_backed", label: "Project-backed", n: tiers.project_backed, tone: "bg-progress" },
    { key: "claimed", label: "Claimed only", n: tiers.claimed, tone: "bg-unverified" },
    { key: "expired", label: "Proof expired", n: tiers.expired, tone: "bg-blocked" },
  ];
  const total = parts.reduce((a, p) => a + p.n, 0);
  if (!total) return <EmptyState title="No skills recorded yet" />;
  return (
    <div>
      <div className="flex h-4 w-full overflow-hidden rounded-full bg-muted" role="img" aria-label="Share of student skills by trust level">
        {parts.map((p) => (p.n ? <div key={p.key} className={p.tone} style={{ width: `${(p.n / total) * 100}%` }} title={`${p.label}: ${p.n}`} /> : null))}
      </div>
      <ul className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        {parts.map((p) => (
          <li key={p.key}>
            <Legend tone={p.tone} label={p.label} />
            <p className="metric mt-1 text-xl tabular-nums">{p.n}</p>
            <p className="text-xs text-muted-foreground">{pct(p.n, total)}% of {total} skills</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AnalyticsScreen() {
  const q = useQuery({ queryKey: ["officer-analytics"], queryFn: () => api<Analytics>("/officer/analytics") });
  if (q.isLoading) return <Loading />;
  if (!q.data) return <p role="alert" className="text-sm text-destructive">Could not load analytics.</p>;
  const a = q.data;
  const maxBand = Math.max(1, ...a.cgpaBands.bands.map((b) => b.students));

  return (
    <div className="space-y-6">
      <PageHeader title="Analytics" hint="How your college is doing across drives, students and skills. Every figure is counted from your college's records." />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Students placed" value={a.students.placed} hint={a.students.placementRate === null ? undefined : `${a.students.placementRate}% of ${a.students.total} students hold an offer`} />
        <StatCard label="Applications" value={a.funnel[0].count} hint={`${a.students.applied} of ${a.students.total} students have applied to at least one drive`} />
        <StatCard label="Average accepted package" value={a.offers.averageCtcLpa === null ? "–" : `${a.offers.averageCtcLpa} LPA`} hint={a.offers.highestCtcLpa === null ? "No accepted offers yet" : `Highest accepted: ${a.offers.highestCtcLpa} LPA across ${a.offers.accepted} offer(s)`} />
        <StatCard label="Drives" value={a.drives.published} hint={`${a.drives.open} open for applications, ${a.drives.drafts} draft(s)`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Placement funnel</CardTitle>
            <CardDescription>Applications that reached each stage, across all drives.</CardDescription>
          </CardHeader>
          <CardContent>{a.funnel[0].count ? <Funnel rows={a.funnel} /> : <EmptyState title="No applications yet" />}</CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Last 8 weeks</CardTitle>
            <CardDescription>New applications, shortlists approved and offers made each week.</CardDescription>
          </CardHeader>
          <CardContent>
            <Weekly rows={a.weekly} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Drive performance</CardTitle>
          <CardDescription>Applicants, shortlists and offers per drive, with the average skill match of those who applied.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {a.perDrive.length ? (
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="pb-2 font-medium">Drive</th>
                  <th className="pb-2 text-right font-medium">Applied</th>
                  <th className="pb-2 text-right font-medium">Shortlisted</th>
                  <th className="pb-2 text-right font-medium">Offers</th>
                  <th className="pb-2 text-right font-medium">Avg match</th>
                  <th className="w-40 pb-2 pl-4 font-medium">Shortlist rate</th>
                </tr>
              </thead>
              <tbody>
                {a.perDrive.map((d) => (
                  <tr key={d.id} className="border-b last:border-0">
                    <td className="py-2.5">
                      <span className="font-medium">{d.company}</span>
                      <span className="text-muted-foreground"> · {d.roleTitle}</span>
                      {!d.open && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">Closed</span>}
                    </td>
                    <td className="py-2.5 text-right tabular-nums">{d.applications}</td>
                    <td className="py-2.5 text-right tabular-nums">{d.shortlisted}</td>
                    <td className="py-2.5 text-right tabular-nums">{d.offers}</td>
                    <td className="py-2.5 text-right tabular-nums">{d.avgMatch === null ? "–" : `${d.avgMatch}%`}</td>
                    <td className="py-2.5 pl-4">
                      <Bar value={d.shortlisted} max={d.applications} tone="bg-primary" />
                      <span className="text-[11px] text-muted-foreground">{pct(d.shortlisted, d.applications)}%</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <EmptyState title="No published drives yet" />
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>By branch</CardTitle>
            <CardDescription>Students, how many applied and how many hold an offer.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {a.byBranch.map((b) => (
              <div key={b.branch}>
                <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-medium">{b.branch}</span>
                  <span className="text-xs text-muted-foreground">
                    {b.students} students · {b.applied} applied · {b.placed} placed
                    {b.avgCgpa !== null && ` · CGPA ${b.avgCgpa}`}
                    {b.avgVerifiedSkills !== null && ` · ${b.avgVerifiedSkills} verified skills each`}
                  </span>
                </div>
                <Bar value={b.applied} max={b.students} tone="bg-progress" />
                <div className="mt-1">
                  <Bar value={b.placed} max={b.students} tone="bg-verified" />
                </div>
              </div>
            ))}
            <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
              <Legend tone="bg-progress" label="Applied (share of branch)" />
              <Legend tone="bg-verified" label="Placed (share of branch)" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>CGPA spread</CardTitle>
            <CardDescription>Officer-confirmed CGPA only. {a.cgpaBands.unconfirmed} student(s) are still waiting for confirmation.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {a.cgpaBands.bands.map((b) => (
              <div key={b.label}>
                <div className="mb-1 flex justify-between text-sm">
                  <span>{b.label}</span>
                  <span className="metric tabular-nums">{b.students}</span>
                </div>
                <Bar value={b.students} max={maxBand} />
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>How well students can prove their skills</CardTitle>
          <CardDescription>Every skill on every student profile, by the strongest proof behind it. Expired proof no longer counts as Verified.</CardDescription>
        </CardHeader>
        <CardContent>
          <TierBar tiers={a.skillTiers} />
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Applications awaiting review" value={a.reviewQueue.applicationsAwaiting} hint="Still in the Applied stage" />
        <StatCard label="Sign-off requests pending" value={a.reviewQueue.pendingSignoffs} hint="Students asking for a skill to be confirmed" />
        <StatCard label="Appeals pending" value={a.reviewQueue.pendingAppeals} hint="Exception requests on academic rules" />
        <StatCard label="Academic records to confirm" value={a.reviewQueue.academicsToConfirm} hint="Students whose CGPA is not yet confirmed" />
        <StatCard label="Onboarded students" value={`${a.students.onboarded}/${a.students.total}`} hint="Finished the 7-step onboarding" />
        <StatCard label="Roadmap progress" value={a.roadmaps.averagePercent === null ? "–" : `${a.roadmaps.averagePercent}%`} hint={`${a.roadmaps.withRoadmap} students have a saved roadmap`} />
        <StatCard label="Emails sent" value={a.email.sent} hint={`${a.email.failed} failed, ${a.email.queued} queued`} />
        <StatCard label="Offers made" value={a.offers.total} hint={`${a.offers.accepted} accepted`} />
      </div>

      <p className="text-xs text-muted-foreground">{a.source}</p>
    </div>
  );
}
