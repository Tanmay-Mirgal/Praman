"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle, Empty, Loading, Table, Td, Th } from "@/components/ui/primitives";

interface Heat {
  states: string[];
  rows: Array<Record<string, string | number>>;
}
interface Metrics {
  studentsWithVerifiedSkill: number;
  totalVerifiedSkills: number;
  eligiblePerDrive: Array<{ driveId: string; company: string; roleTitle: string; eligible: number; total: number }>;
  openAppeals: number;
}

const cellColor = (state: string, n: number): string => {
  if (n === 0) return "bg-slate-50 text-slate-300";
  const tone = { claimed: "bg-slate-200", evidence_linked: "bg-blue-200", verified: "bg-green-300", expired: "bg-orange-200" }[state];
  return `${tone ?? ""} font-medium`;
};

function Metric({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <Card>
      <CardContent>
        <p className="text-xs uppercase text-slate-500">{label}</p>
        <p className="text-3xl font-semibold">{value}</p>
        {sub && <p className="text-xs text-slate-500">{sub}</p>}
      </CardContent>
    </Card>
  );
}

export default function OfficerDashboard() {
  const heat = useQuery({ queryKey: ["heatmap"], queryFn: () => api<Heat>("/dashboard/heatmap") });
  const metrics = useQuery({ queryKey: ["metrics"], queryFn: () => api<Metrics>("/dashboard/metrics") });
  const ds = useQuery({
    queryKey: ["demand-supply"],
    queryFn: () => api<{ rows: Array<{ skillId: string; label: string; demand: number; supply: number }> }>("/dashboard/demand-supply"),
  });

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Students with ≥1 verified skill" value={metrics.data?.studentsWithVerifiedSkill ?? "-"} />
        <Metric label="Total verified skills" value={metrics.data?.totalVerifiedSkills ?? "-"} />
        <Metric
          label="Eligible per drive"
          value={metrics.data?.eligiblePerDrive.map((d) => d.eligible).join(" / ") || "-"}
          sub={metrics.data?.eligiblePerDrive.map((d) => d.company).join(" / ")}
        />
        <Metric label="Open appeals" value={metrics.data?.openAppeals ?? "-"} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Skill heatmap (skills × states)</CardTitle>
        </CardHeader>
        <CardContent>
          {heat.isLoading && <Loading />}
          {heat.data && heat.data.rows.length === 0 && <Empty>No skill data yet.</Empty>}
          {heat.data && heat.data.rows.length > 0 && (
            <div
              className="grid gap-1 text-sm"
              style={{ gridTemplateColumns: `minmax(8rem,1.5fr) repeat(${heat.data.states.length}, minmax(4rem,1fr))` }}
            >
              <div />
              {heat.data.states.map((s) => (
                <div key={s} className="text-center text-xs font-medium text-slate-600">
                  {s.replace("_", " ")}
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
            <Empty>No approved JDs yet.</Empty>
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
                    <Td className={r.demand > r.supply ? "font-medium text-red-700" : ""}>{r.supply}</Td>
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
