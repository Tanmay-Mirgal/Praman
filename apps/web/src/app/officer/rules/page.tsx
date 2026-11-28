"use client";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type GroupStat } from "@/lib/api";
import { fmtDate } from "@/lib/utils";
import { useToast } from "@/components/providers";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Table, Td, Th } from "@/components/ui/primitives";

interface Rule {
  id: string;
  type: "min_cgpa" | "max_backlogs" | "required_verified_skills";
  value?: number;
  skills?: string[];
  minCount?: number;
  label: string;
}
interface RuleSetDoc {
  _id: string;
  version: number;
  isActive: boolean;
  createdAt: string;
  definition: { rules: Rule[] };
}
interface Sim {
  currentVersion: number;
  current: { eligible: number; total: number };
  draft: { eligible: number; total: number };
  flips: Array<{ id: string; name: string; direction: "lost" | "gained" }>;
  fairness: { gender: GroupStat[]; category: GroupStat[]; branch: GroupStat[] };
}

function FairnessTable({ title, rows }: { title: string; rows: GroupStat[] }) {
  return (
    <div>
      <h4 className="mb-1 text-sm font-medium">{title}</h4>
      <Table>
        <thead>
          <tr>
            <Th>Group</Th>
            <Th>n</Th>
            <Th>Selection rate</Th>
            <Th>Impact ratio</Th>
            <Th>Note</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.group} className={r.flagged ? "bg-red-50" : ""}>
              <Td>{r.group}</Td>
              <Td>{r.n}</Td>
              <Td>{(r.rate * 100).toFixed(0)}%</Td>
              <Td className={r.flagged ? "font-semibold text-red-700" : ""}>
                {r.impactRatio === null ? "-" : r.impactRatio.toFixed(2)} {r.flagged && "⚑ < 0.8"}
              </Td>
              <Td className="text-xs text-amber-700">{r.warning}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

export default function RulesPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const active = useQuery({ queryKey: ["rules-active"], queryFn: () => api<{ ruleSet: RuleSetDoc }>("/rules/active") });
  const versions = useQuery({ queryKey: ["rules-versions"], queryFn: () => api<{ versions: RuleSetDoc[] }>("/rules/versions") });
  const catalog = useQuery({
    queryKey: ["catalog"],
    queryFn: () => api<{ skills: Array<{ _id: string; label: string }> }>("/skills/catalog"),
  });

  const [cgpa, setCgpa] = useState(7);
  const [backlogs, setBacklogs] = useState(0);
  const [minCount, setMinCount] = useState(1);
  const [skillIds, setSkillIds] = useState<string[]>([]);
  const [sim, setSim] = useState<Sim | null>(null);

  useEffect(() => {
    const rules = active.data?.ruleSet.definition.rules;
    if (!rules) return;
    setCgpa(rules.find((r) => r.type === "min_cgpa")?.value ?? 7);
    setBacklogs(rules.find((r) => r.type === "max_backlogs")?.value ?? 0);
    const sk = rules.find((r) => r.type === "required_verified_skills");
    setSkillIds(sk?.skills ?? []);
    setMinCount(sk?.minCount ?? 1);
  }, [active.data]);

  const labelOf = (id: string) => catalog.data?.skills.find((s) => s._id === id)?.label ?? id;
  const definition = {
    rules: [
      { id: "r1", type: "min_cgpa", value: cgpa, label: `CGPA >= ${cgpa}` },
      { id: "r2", type: "max_backlogs", value: backlogs, label: backlogs === 0 ? "No active backlogs" : `At most ${backlogs} backlog(s)` },
      ...(skillIds.length
        ? [
            {
              id: "r3",
              type: "required_verified_skills",
              skills: skillIds,
              minCount,
              label: `At least ${minCount} of: ${skillIds.map(labelOf).join(", ")} verified`,
            },
          ]
        : []),
    ],
  };

  const simulate = useMutation({
    mutationFn: () => api<Sim>("/rules/simulate", { body: { definition } }),
    onSuccess: setSim,
  });
  const publish = useMutation({
    mutationFn: () => api<{ ruleSet: { version: number } }>("/rules/publish", { body: { definition } }),
    onSuccess: (r) => {
      toast(`Published rule set v${r.ruleSet.version}`, "success");
      setSim(null);
      qc.invalidateQueries({ queryKey: ["rules-active"] });
      qc.invalidateQueries({ queryKey: ["rules-versions"] });
      qc.invalidateQueries({ queryKey: ["metrics"] });
    },
  });

  const toggle = (id: string) => setSkillIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  return (
    <>
      <Card>
        <CardHeader className="flex items-center gap-2">
          <CardTitle>Eligibility rules</CardTitle>
          {active.data && <Badge tone="green">active v{active.data.ruleSet.version}</Badge>}
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2">
              Min CGPA
              <Input type="number" step="0.1" min={0} max={10} className="w-24" value={cgpa} onChange={(e) => setCgpa(Number(e.target.value))} />
            </label>
            <label className="flex items-center gap-2">
              Max backlogs
              <Input type="number" min={0} className="w-24" value={backlogs} onChange={(e) => setBacklogs(Number(e.target.value))} />
            </label>
            <label className="flex items-center gap-2">
              Min verified skills from list
              <Input type="number" min={1} className="w-24" value={minCount} onChange={(e) => setMinCount(Math.max(1, Number(e.target.value)))} />
            </label>
          </div>
          <div>
            <p className="mb-1 text-slate-600">Required skills (any {minCount} must be verified):</p>
            <div className="flex max-h-40 flex-wrap gap-1 overflow-auto">
              {catalog.data?.skills.map((s) => (
                <button
                  key={s._id}
                  type="button"
                  onClick={() => toggle(s._id)}
                  className={`rounded-full border px-2 py-0.5 text-xs ${skillIds.includes(s._id) ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white"}`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex gap-2">
            <Button disabled={simulate.isPending} onClick={() => simulate.mutate()}>
              {simulate.isPending ? "Simulating..." : "Simulate"}
            </Button>
            <Button variant="outline" disabled={!sim || publish.isPending} onClick={() => publish.mutate()}>
              Publish as v{(active.data?.ruleSet.version ?? 0) + 1}
            </Button>
            {!sim && <span className="self-center text-xs text-slate-500">Simulate first to enable Publish.</span>}
          </div>
        </CardContent>
      </Card>

      {sim && (
        <Card>
          <CardHeader>
            <CardTitle>
              Impact: eligible {sim.current.eligible}/{sim.current.total} → {sim.draft.eligible}/{sim.draft.total}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {sim.flips.length === 0 ? (
              <Empty>No students flip under this draft.</Empty>
            ) : (
              <div>
                <h4 className="mb-1 text-sm font-medium">{sim.flips.length} student(s) flip</h4>
                <ul className="max-h-48 overflow-auto text-sm">
                  {sim.flips.map((f) => (
                    <li key={f.id}>
                      {f.name}{" "}
                      <Badge tone={f.direction === "lost" ? "red" : "green"}>{f.direction === "lost" ? "eligible → not" : "not → eligible"}</Badge>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <FairnessTable title="By gender (synthetic attribute)" rows={sim.fairness.gender} />
            <FairnessTable title="By category (synthetic attribute)" rows={sim.fairness.category} />
            <FairnessTable title="By branch" rows={sim.fairness.branch} />
            <p className="text-xs text-slate-500">Impact ratio = group selection rate / highest group rate; flagged below 0.8. Synthetic data, illustrative only.</p>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Versions</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-1 text-sm">
            {versions.data?.versions.map((v) => (
              <li key={v._id}>
                v{v.version} - {fmtDate(v.createdAt)} {v.isActive && <Badge tone="green">active</Badge>}
                <span className="ml-2 text-slate-500">{v.definition.rules.map((r) => r.label).join(" · ")}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </>
  );
}
