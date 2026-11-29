import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/providers";
import { decideSignoff, fetchMySignoffs, fetchSignoffQueue, requestSignoff, withdrawSignoff } from "../services/signoffApi";
import type { SignoffStatus } from "../schemas/types";

const msg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/** A student's own sign-off requests, newest first. */
export const useMySignoffs = () => useQuery({ queryKey: ["my-signoffs"], queryFn: fetchMySignoffs });

export function useRequestSignoff(onDone: () => void) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: requestSignoff,
    onSuccess: () => {
      toast("Sent to your placement officer", "success");
      void qc.invalidateQueries({ queryKey: ["my-signoffs"] });
      void qc.invalidateQueries({ queryKey: ["skill-history"] });
      onDone();
    },
    onError: (e) => toast(msg(e, "Could not send the request")),
  });
}

export function useWithdrawSignoff() {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: withdrawSignoff,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["my-signoffs"] });
      void qc.invalidateQueries({ queryKey: ["skill-history"] });
    },
    onError: (e) => toast(msg(e, "Could not withdraw the request")),
  });
}

export const useSignoffQueue = (status: SignoffStatus) => useQuery({ queryKey: ["signoff-queue", status], queryFn: () => fetchSignoffQueue(status) });

export function useDecideSignoff(onDone: () => void) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; decision: "approve" | "decline"; note?: string }) => decideSignoff(id, body),
    onSuccess: (r) => {
      toast(r.signoff.status === "approved" ? `${r.signoff.skill} signed off` : "Request declined", "success");
      void qc.invalidateQueries({ queryKey: ["signoff-queue"] });
      onDone();
    },
    onError: (e) => toast(msg(e, "Could not save the decision")),
  });
}
