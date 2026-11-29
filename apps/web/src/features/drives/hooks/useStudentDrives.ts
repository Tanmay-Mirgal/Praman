import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useToast } from "@/components/providers";
import type { DriveTabId, StudentDriveRow } from "../schemas/types";

export interface DriveFilterState {
  role: string;
  minCtc: string;
  sort: "deadline" | "ctc";
}

/** Drives sorted into the three tabs the server decides (ready, almost, all), with the All tab's filters. */
export function useStudentDrives() {
  const q = useQuery({ queryKey: ["student-drives"], queryFn: () => api<{ drives: StudentDriveRow[] }>("/me/drives") });
  const qc = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState<DriveTabId>("ready");
  const [filters, setFilters] = useState<DriveFilterState>({ role: "", minCtc: "", sort: "deadline" });

  const open = useMemo(() => (q.data?.drives ?? []).filter((d) => d.open || d.application), [q.data]);
  const byTab = useMemo(() => {
    const free = open.filter((d) => !d.application);
    const all = open
      .filter((d) => d.roleTitle.toLowerCase().includes(filters.role.trim().toLowerCase()) || d.company.toLowerCase().includes(filters.role.trim().toLowerCase()))
      .filter((d) => !filters.minCtc || (d.ctcLpa ?? 0) >= Number(filters.minCtc))
      .sort((a, b) => (filters.sort === "ctc" ? (b.ctcLpa ?? 0) - (a.ctcLpa ?? 0) : new Date(a.deadline ?? "2100-01-01").getTime() - new Date(b.deadline ?? "2100-01-01").getTime()));
    return { ready: free.filter((d) => d.tab === "ready"), almost: free.filter((d) => d.tab === "almost"), all };
  }, [open, filters]);

  const apply = useMutation({
    mutationFn: (driveId: string) => api("/me/applications", { body: { driveId } }),
    onSuccess: () => {
      toast("Application sent", "success");
      void qc.invalidateQueries({ queryKey: ["student-drives"] });
      void qc.invalidateQueries({ queryKey: ["my-drives"] });
    },
    onError: (e) => toast(e instanceof Error ? e.message : "Could not apply"),
  });
  return { isLoading: q.isLoading, byTab, tab, setTab, filters, setFilters, apply: (id: string) => apply.mutate(id), applying: apply.isPending ? (apply.variables as string) : null };
}
