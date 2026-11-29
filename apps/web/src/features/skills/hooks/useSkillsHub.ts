import { useQuery } from "@tanstack/react-query";
import { api, type ProfileView } from "@/lib/api";
import { fetchBundles } from "../services/assessmentApi";
import { tiered, type RefreshItem } from "../schemas/types";

/** The student's skills (with tier and evidence), role readiness and the stack assessments that would verify more of them. */
export function useSkillsHub() {
  const profile = useQuery({ queryKey: ["me-profile"], queryFn: () => api<ProfileView>("/me/profile") });
  const bundles = useQuery({ queryKey: ["assessment-bundles"], queryFn: fetchBundles });
  const refresh = useQuery({ queryKey: ["skill-refresh-plan"], queryFn: () => api<{ items: RefreshItem[] }>("/me/skills/refresh-plan") });
  return {
    refreshItems: refresh.data?.items ?? [],
    profile: profile.data,
    skills: (profile.data?.skills ?? []).map(tiered),
    bundles: bundles.data?.bundles ?? [],
    nextBundleId: bundles.data?.nextBundleId ?? null,
    isLoading: profile.isLoading || bundles.isLoading,
    error: profile.error ?? bundles.error,
  };
}

export interface HistoryEvent {
  at: string;
  action: string;
  label: string;
}
/** One skill's timeline: proofs added, lapsed and renewed, and sign-off activity. Loaded only when its drawer opens. */
export const useSkillHistory = (skill: string | null) =>
  useQuery({ queryKey: ["skill-history", skill], queryFn: () => api<{ events: HistoryEvent[] }>(`/me/skills/${encodeURIComponent(skill!)}/history`), enabled: skill !== null });
