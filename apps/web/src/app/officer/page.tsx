"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle, Empty, Loading, Stat, Table, Td, Th } from "@/components/ui/primitives";

interface Heat {
  states: string[];
  rows: Array<Record<string, string | number>>;
  branches: string[];
  branch: string | null;
}
interface Pipeline {
  students: number;
  placedStudents: number;
  placementRate: number | null;
  verifiedSkillCoverage: number | null;
  gapClosureRate: number | null;
  shortlistToOfferRatio: number | null;
  avgTimeToShortlistDays: number | null;
  recruiterEngagement: number | null;
}
const pct = (v: number | null | undefined) => (v === null || v === undefined ? "n/a" : `${(v * 100).toFixed(0)}%`);
interface Metrics {
  studentsWithVerifiedSkill: number;
  totalVerifiedSkills: number;
  eligiblePerDrive: Array<{ driveId: string; company: string; roleTitle: string; eligible: number; total: number }>;
  openAppeals: number;
  pipeline: Pipeline;
}

const cellColor = (state: string, n: number): string => {
  if (n === 0) return "bg-paper text-claim/40";
  const tone = { claimed: "bg-claim-soft text-claim", observed: "bg-claim-soft text-claim", evidence_linked: "bg-evid-soft text-evid", verified: "bg-seal-soft text-seal", expired: "bg-lapse-soft text-lapse" }[state];
  return `${tone ?? ""} font-semibold`;
};

const Metric = Stat;

export default function OfficerDashboard() {
  const [branch, setBranch] = useState("");
  const heat = useQuery({
    queryKey: ["heatmap", branch],
    queryFn: () => api<Heat>(`/dashboard/heatmap${branch ? `?branch=${encodeURIComponent(branch)}` : ""}`),
  });
  const metrics = useQuery({ queryKey: ["metrics"], queryFn: () => api<Metrics>("/dashboard/metrics") });
  const ds = useQuery({
    queryKey: ["demand-supply"],
    queryFn: () => api<{ rows: Array<{ skillId: string; label: string; demand: number; supply: number }> }>("/dashboard/demand-supply"),
  });

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Students with a verified skill" value={metrics.data?.studentsWithVerifiedSkill ?? "-"} />
        <Metric label="Total verified skills" value={metrics.data?.totalVerifiedSkills ?? "-"} />
        <Metric
          label="Eligible per drive"
          value={metrics.data?.eligiblePerDrive.map((d) => d.eligible).join(" / ") || "-"}
          hint={metrics.data?.eligiblePerDrive.map((d) => d.company).join(" / ")}
        />
        <Metric label="Open appeals" value={metrics.data?.openAppeals ?? "-"} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Metric label="Placement rate" value={pct(metrics.data?.pipeline.placementRate)} hint={`${metrics.data?.pipeline.placedStudents ?? 0} of ${metrics.data?.pipeline.students ?? 0} students have an offer`} />
        <Metric label="Verified skill coverage" value={pct(metrics.data?.pipeline.verifiedSkillCoverage)} hint="Students with at least one verified skill" />
        <Metric label="Skill-gap closure" value={pct(metrics.data?.pipeline.gapClosureRate)} hint="Verified share of skills their target roles need" />
        <Metric label="Shortlist to offer" value={pct(metrics.data?.pipeline.shortlistToOfferRatio)} hint="Offers per shortlisted candidate" />
        <Metric label="Time to shortlist" value={metrics.data?.pipeline.avgTimeToShortlistDays == null ? "n/a" : `${metrics.data.pipeline.avgTimeToShortlistDays.toFixed(1)} d`} hint="Average days from application" />
        <Metric label="Recruiter engagement" value={metrics.data?.pipeline.recruiterEngagement == null ? "n/a" : metrics.data.pipeline.recruiterEngagement.toFixed(1)} hint="Feedback notes per shortlisted candidate" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Where each skill sits on the ladder</CardTitle>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <span className="text-claim">Branch</span>
            <select className="rounded-lg border border-line bg-white px-2 py-1" value={branch} onChange={(e) => setBranch(e.target.value)}>
              <option value="">All branches</option>
              {heat.data?.branches.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </label>
        </CardHeader>
        <CardContent>
          {heat.isLoading && <Loading />}
          {heat.data && heat.data.rows.length === 0 && <Empty>No skill data yet. Once students claim or import skills, they appear here.</Empty>}
          {heat.data && heat.data.rows.length > 0 && (
            <div
              className="grid gap-1 text-sm"
              style={{ gridTemplateColumns: `minmax(8rem,1.5fr) repeat(${heat.data.states.length}, minmax(4rem,1fr))` }}
            >
              <div />
              {heat.data.states.map((s) => (
                <div key={s} className="text-center text-xs font-medium text-claim">
                  {s === "evidence_linked" ? "linked" : s}
                </div>
              ))}
              {heat.data.rows.map((r) => (
                <div key={String(r.skillId)} className="contents">
                  <div className="py-1">{String(r.label)}</div>
                  {heat.data.states.map((s) => (
                    <div key={s} className={`rounded py-1 text-center ${cellColor(s, Number(r[s]))}`}>
                      {Number(r[s])}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Demand vs supply</CardTitle>
        </CardHeader>
        <CardContent>
          {ds.data && ds.data.rows.length === 0 ? (
            <Empty>No approved job descriptions yet. Paste one in the JD profiler and approve it to see demand.</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Skill</Th>
                  <Th>Demand (approved JDs)</Th>
                  <Th>Supply (students verified)</Th>
                </tr>
              </thead>
              <tbody>
                {ds.data?.rows.map((r) => (
                  <tr key={r.skillId}>
                    <Td>{r.label}</Td>
                    <Td>{r.demand}</Td>
                    <Td className={r.demand > r.supply ? "font-medium text-alarm" : ""}>{r.supply}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </CardContent>
      </Card>
    </>
  );
}
