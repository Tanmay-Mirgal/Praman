import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/providers";
import { decideAppeal, fetchDriveAppeals, fileAppeal, withdrawAppeal } from "../services/appealApi";

const msg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

export function useFileAppeal(driveId: string, onDone: () => void) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (body: { ruleId: string; reason: string }) => fileAppeal(driveId, body),
    onSuccess: () => {
      toast("Appeal sent to your placement officer", "success");
      void qc.invalidateQueries({ queryKey: ["student-drives"] });
      onDone();
    },
    onError: (e) => toast(msg(e, "Could not send the appeal")),
  });
}

export function useWithdrawAppeal() {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: withdrawAppeal,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["student-drives"] }),
    onError: (e) => toast(msg(e, "Could not withdraw the appeal")),
  });
}

export const useDriveAppeals = (driveId: string) => useQuery({ queryKey: ["drive-appeals", driveId], queryFn: () => fetchDriveAppeals(driveId) });

export function useDecideAppeal(driveId: string, onDone: () => void) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; decision: "accept" | "reject"; note?: string }) => decideAppeal(id, body),
    onSuccess: (r) => {
      toast(r.appeal.status === "accepted" ? "Appeal accepted. The student can now apply." : "Appeal not accepted", "success");
      void qc.invalidateQueries({ queryKey: ["drive-appeals", driveId] });
      onDone();
    },
    onError: (e) => toast(msg(e, "Could not save the decision")),
  });
}
