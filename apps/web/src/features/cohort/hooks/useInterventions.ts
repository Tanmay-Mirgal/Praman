import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/providers";
import { completeIntervention, fetchInterventions, fetchRecommendations, planIntervention } from "../services/cohortApi";

const msg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

export const useRecommendations = () => useQuery({ queryKey: ["intervention-recs"], queryFn: fetchRecommendations });
export const useInterventions = () => useQuery({ queryKey: ["interventions"], queryFn: fetchInterventions });

export function usePlanIntervention(onDone: () => void) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: planIntervention,
    onSuccess: () => {
      toast("Session planned. Gain is tracked from today.", "success");
      void qc.invalidateQueries({ queryKey: ["interventions"] });
      onDone();
    },
    onError: (e) => toast(msg(e, "Could not plan the session")),
  });
}

export function useCompleteIntervention() {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: completeIntervention,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["interventions"] }),
    onError: (e) => toast(msg(e, "Could not mark it completed")),
  });
}
