"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { api, downloadFile } from "@/lib/api";
import { useToast } from "@/components/providers";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState } from "@/components/shared/EmptyState";
import { Loading } from "@/components/shared/Loader";
import { PageHeader } from "@/components/shared/PageHeader";
import { StatCard } from "@/components/shared/StatCard";
import { fmtDay } from "@/components/wizard";

type Tab = "placed" | "offers" | "not_placed" | "all";
type Status = "placed" | "offered" | "in_process" | "declined" | "not_selected" | "not_applied";

interface Row {
  studentId: string;
  name: string;
  email: string;
  branch: string | null;
  gradYear: number | null;
  cgpa: number | null;
  status: Status;
  statusLabel: string;
  company: string | null;
  roleTitle: string | null;
  ctcLpa: number | null;
  offeredAt: string | null;
}
interface Report {
  tab: Tab;
  rows: Row[];
  summary: {
    students: number;
    placed: number;
    offersPending: number;
    notPlaced: number;
    placementRate: number | null;
    averageLpa: number | null;
    medianLpa: number | null;
    highestLpa: number | null;
    byCompany: Array<{ company: string; placed: number; averageLpa: number | null }>;
    branches: string[];
  };
  source: string;
}

const TONE: Record<Status, "verified" | "attention" | "progress" | "blocked" | "neutral" | "unverified"> = {
  placed: "verified",
  offered: "attention",
  in_process: "progress",
  declined: "blocked",
  not_selected: "neutral",
  not_applied: "unverified",
};
const lpa = (n: number | null) => (n === null ? "–" : `${n} LPA`);

export function ReportsScreen() {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("placed");
  const [branch, setBranch] = useState("");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  const params = new URLSearchParams({ tab });
  if (branch) params.set("branch", branch);
  if (q) params.set("q", q);
  const report = useQuery({ queryKey: ["officer-reports", tab, branch, q], queryFn: () => api<Report>(`/officer/reports?${params.toString()}`), placeholderData: (prev) => prev });
  // The summary and branch list do not depend on the tab, so they stay on screen while a tab loads.
  const data = report.data;
  const s = data?.summary;

  const exportCsv = async () => {
    setBusy(true);
    try {
      await downloadFile(`/officer/reports.csv?${params.toString()}`, `placement-report-${tab}.csv`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not export the report");
    } finally {
      setBusy(false);
    }
  };

  if (!data && report.isLoading) return <Loading />;
  if (!data || !s) return <p role="alert" className="text-sm text-destructive">Could not load the report.</p>;

  const tabs: Array<{ value: Tab; label: string; n: number }> = [
    { value: "placed", label: "Placed", n: s.placed },
    { value: "offers", label: "Offers pending", n: s.offersPending },
    { value: "not_placed", label: "Not placed", n: s.notPlaced },
    { value: "all", label: "All students", n: s.students },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Placement reports" hint="Who is placed, at what package, and who is still in the process. A student counts as placed once an officer records the offer as accepted.">
        <Button variant="outline" disabled={busy || data.rows.length === 0} onClick={exportCsv}>
          <Download /> {busy ? "Exporting..." : "Export CSV"}
        </Button>
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Students placed" value={s.placed} hint={s.placementRate === null ? undefined : `${s.placementRate}% of ${s.students} students`} />
        <StatCard label="Average package" value={lpa(s.averageLpa)} hint={s.medianLpa === null ? "No accepted offers yet" : `Median ${s.medianLpa} LPA`} />
        <StatCard label="Highest package" value={lpa(s.highestLpa)} hint={s.byCompany[0] ? `Most placements: ${s.byCompany[0].company}` : undefined} />
        <StatCard label="Offers pending" value={s.offersPending} hint="Offer made, not yet accepted" />
      </div>

      <Card>
        <CardHeader className="gap-3">
          <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
            <TabsList aria-label="Report view" className="flex flex-wrap gap-1">
              {tabs.map((t) => (
                <TabsTrigger key={t.value} value={t.value}>
                  {t.label} <span className="metric ml-1.5 text-xs text-muted-foreground">{t.n}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <div className="flex flex-wrap gap-2">
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search a student or company" aria-label="Search" className="w-full sm:w-72" />
            <Select value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="Branch" className="w-full sm:w-48">
              <option value="">All branches</option>
              {s.branches.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </Select>
          </div>
        </CardHeader>
        <CardContent className="overflow-x-auto pt-0">
          {data.rows.length === 0 ? (
            <EmptyState
              compact
              title={tab === "placed" ? "No placements recorded yet" : "Nothing to show here"}
              description={tab === "placed" ? "Open a drive, schedule interviews, then use Record offer on a student. Accepted offers appear here with their package." : "Try another tab, branch or search."}
              action={tab === "placed" ? { label: "Go to drives", href: "/officer/drives" } : undefined}
            />
          ) : (
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="pb-2 font-medium">Student</th>
                  <th className="pb-2 font-medium">Branch</th>
                  <th className="pb-2 font-medium">Company and role</th>
                  <th className="pb-2 text-right font-medium">Package</th>
                  <th className="pb-2 pl-4 font-medium">Status</th>
                  <th className="pb-2 font-medium">Offer date</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.studentId} className="border-b last:border-0">
                    <td className="py-2.5">
                      <Link href={`/officer/students/${r.studentId}`} className="font-medium underline-offset-2 hover:underline">
                        {r.name}
                      </Link>
                      {r.email && <span className="block text-xs text-muted-foreground">{r.email}</span>}
                    </td>
                    <td className="py-2.5 text-muted-foreground">{[r.branch, r.gradYear].filter(Boolean).join(" · ") || "–"}</td>
                    <td className="py-2.5">
                      {r.company ? (
                        <>
                          <span className="font-medium">{r.company}</span>
                          <span className="block text-xs text-muted-foreground">{r.roleTitle}</span>
                        </>
                      ) : (
                        <span className="text-muted-foreground">–</span>
                      )}
                    </td>
                    <td className="metric py-2.5 text-right tabular-nums">{lpa(r.ctcLpa)}</td>
                    <td className="py-2.5 pl-4">
                      <Badge variant={TONE[r.status]}>{r.statusLabel}</Badge>
                    </td>
                    <td className="py-2.5 text-muted-foreground">{r.offeredAt ? fmtDay(r.offeredAt) : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      {s.byCompany.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Placements by company</CardTitle>
            <CardDescription>Accepted offers and the average package each company paid.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {s.byCompany.map((c) => (
                <li key={c.company} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="font-medium">{c.company}</span>
                  <span className="text-muted-foreground">
                    <span className="metric">{c.placed}</span> placed · average <span className="metric">{lpa(c.averageLpa)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
      <p className="text-xs text-muted-foreground">{data.source}</p>
    </div>
  );
}
