import { useQuery } from "@tanstack/react-query";
import { api, type ProfileView } from "@/lib/api";
import { fetchBundles } from "../services/assessmentApi";
import { tiered } from "../schemas/types";

/** The student's skills (with tier and evidence), role readiness and the stack assessments that would verify more of them. */
export function useSkillsHub() {
  const profile = useQuery({ queryKey: ["me-profile"], queryFn: () => api<ProfileView>("/me/profile") });
  const bundles = useQuery({ queryKey: ["assessment-bundles"], queryFn: fetchBundles });
  return {
    profile: profile.data,
    skills: (profile.data?.skills ?? []).map(tiered),
    bundles: bundles.data?.bundles ?? [],
    nextBundleId: bundles.data?.nextBundleId ?? null,
    isLoading: profile.isLoading || bundles.isLoading,
    error: profile.error ?? bundles.error,
  };
}
