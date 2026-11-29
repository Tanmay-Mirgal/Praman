import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/providers";
import { confirmShortlist, fetchEmailBatches, fetchProof, previewShortlist, retryFailedEmails } from "../services/driveApi";
import type { Preview } from "../schemas/types";

export const useProof = (driveId: string, appId: string | null) => useQuery({ queryKey: ["proof", driveId, appId], queryFn: () => fetchProof(driveId, appId!), enabled: Boolean(appId) });

/** Loads the review for the chosen applications. It writes nothing; the officer can uncheck people and the counts follow. */
export function useShortlistPreview(driveId: string, ids: string[] | null) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!ids) return setPreview(null);
    let live = true;
    setPreview(null);
    setError(null);
    previewShortlist(driveId, ids).then((p) => live && setPreview(p)).catch((e) => live && setError(e instanceof Error ? e.message : "Could not load the review"));
    return () => {
      live = false;
    };
  }, [driveId, ids]);
  return { preview, error };
}

export function useConfirmShortlist(driveId: string, onDone: () => void) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (body: { applicationIds: string[]; subject?: string; note?: string; notify: boolean }) => confirmShortlist(driveId, body),
    onSuccess: (r) => {
      toast(r.queued ? `${r.shortlisted} shortlisted, ${r.queued} email${r.queued === 1 ? "" : "s"} queued` : `${r.shortlisted} shortlisted`, "success");
      void qc.invalidateQueries({ queryKey: ["drive-apps", driveId] });
      void qc.invalidateQueries({ queryKey: ["email-batches", driveId] });
      onDone();
    },
    onError: (e) => toast(e instanceof Error ? e.message : "Could not approve the shortlist"),
  });
}

/** Delivery progress. Polls every 3 seconds while any batch still has mail waiting or in flight. */
export function useEmailBatches(driveId: string) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["email-batches", driveId], queryFn: () => fetchEmailBatches(driveId), refetchInterval: (query) => (query.state.data?.batches.some((b) => !b.progress.done) ? 3000 : false) });
  const retry = useMutation({
    mutationFn: (batchId: string) => retryFailedEmails(batchId),
    onSuccess: (r) => {
      toast(`${r.retried} email${r.retried === 1 ? "" : "s"} queued again`, "success");
      void qc.invalidateQueries({ queryKey: ["email-batches", driveId] });
    },
  });
  return { batches: q.data?.batches ?? [], isLoading: q.isLoading, retry: (id: string) => retry.mutate(id), retrying: retry.isPending };
}
