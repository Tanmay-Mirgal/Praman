import { EmptyState } from "@/components/shared/EmptyState";
import { Table, Td, Th } from "@/components/ui/table";
import type { Heatmap as Data } from "../schemas/types";

/** Intensity is a tint only; every cell also prints the number, so nothing depends on colour. */
const tint = (pct: number) => `hsl(var(--verified) / ${(pct * 0.0045).toFixed(2)})`;

export function Heatmap({ data }: { data: Data }) {
  if (data.groups.length === 0 || data.skills.length === 0) return <EmptyState compact title="No cohort data yet" description="Publish a drive and have students sign up to see which skills your batch can prove." />;
  const cell = (group: string, skill: string) => data.cells.find((c) => c.group === group && c.skill === skill)!;
  return (
    <div className="overflow-x-auto">
      <Table>
        <thead>
          <tr>
            <Th>{data.by === "branch" ? "Branch" : "Batch"}</Th>
            {data.skills.map((s) => (
              <Th key={s}>{s}</Th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.groups.map((g) => (
            <tr key={g}>
              <Td className="font-medium">
                {g}
                <span className="block text-xs font-normal text-muted-foreground">{cell(g, data.skills[0]).students} students</span>
              </Td>
              {data.skills.map((s) => {
                const c = cell(g, s);
                return c.suppressed ? (
                  <Td key={s} className="text-center text-xs text-muted-foreground" title={`Fewer than ${data.minCell} students, so no percentage is shown`}>
                    n&lt;{data.minCell}
                  </Td>
                ) : (
                  <Td key={s} className="metric text-center" style={{ backgroundColor: tint(c.pct ?? 0) }}>
                    {c.pct}%
                    <span className="block text-xs text-muted-foreground">{c.verified}/{c.students}</span>
                  </Td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
