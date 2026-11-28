"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type SkillState } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle, Empty, Loading, Select, StateBadge, Badge } from "@/components/ui/primitives";

interface Gap {
  role: { id: string; title: string };
  required: Array<{ skillId: string; label: string; state: SkillState | null; verified: boolean }>;
  missing: Array<{ skillId: string; label: string; task: string }>;
}

export default function GapPage() {
  const [roleId, setRoleId] = useState("");
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => api<{ roles: Array<{ _id: string; title: string }> }>("/roles") });
  const gap = useQuery({
    queryKey: ["gap", roleId],
    queryFn: () => api<Gap>(`/me/gap?roleId=${roleId}`),
    enabled: Boolean(roleId),
  });

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Target role</CardTitle>
        </CardHeader>
        <CardContent>
          <Select value={roleId} onChange={(e) => setRoleId(e.target.value)}>
            <option value="">Pick a role...</option>
            {roles.data?.roles.map((r) => (
              <option key={r._id} value={r._id}>
                {r.title}
              </option>
            ))}
          </Select>
          <p className="mt-2 text-xs text-slate-500">Gap = required skills minus your verified skills.</p>
        </CardContent>
      </Card>
      {gap.isLoading && <Loading />}
      {gap.data && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Required for {gap.data.role.title}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {gap.data.required.map((r) => (
                <span key={r.skillId} className="flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-sm">
                  {r.label} {r.state ? <StateBadge state={r.state} /> : <Badge>none</Badge>}
                </span>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Learning path</CardTitle>
            </CardHeader>
            <CardContent>
              {gap.data.missing.length === 0 ? (
                <Empty>No gap. You have every required skill verified.</Empty>
              ) : (
                <ol className="list-decimal space-y-2 pl-5 text-sm">
                  {gap.data.missing.map((m) => (
                    <li key={m.skillId}>
                      <b>{m.label}:</b> {m.task}
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </>
  );
}
