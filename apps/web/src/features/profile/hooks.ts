"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ProfileView } from "@/lib/api";
import { useToast } from "@/components/providers";

export const TARGET_ROLES = ["Backend Developer", "Frontend Developer", "Full-Stack Developer", "Software Engineer", "Data Analyst", "Data Scientist"];

export const useProfile = () => useQuery({ queryKey: ["profile"], queryFn: () => api<ProfileView>("/me/profile") });

/** The wizard step that edits a given part of the profile. */
export const editStep = (step: number) => `/onboarding?step=${step}&edit=1`;

/** Switch the target role. The API takes the whole basics form, so the rest is resent unchanged. */
export function useChangeTargetRole(p: ProfileView) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (targetRole: string) =>
      api("/me/profile/basics", {
        method: "PUT",
        body: {
          name: p.user.name,
          collegeEmail: p.user.collegeEmail ?? p.user.email,
          branch: p.user.branch,
          gradYear: p.user.gradYear,
          targetRole,
          cgpa: p.user.academics.entered.cgpa,
          backlogs: p.user.academics.entered.backlogs,
        },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["profile"] });
      void qc.invalidateQueries({ queryKey: ["roadmap"] });
    },
  });
}

/** Creates a signed public proof link and copies it. */
export function useShareProof() {
  const toast = useToast();
  return useMutation({
    mutationFn: () => api<{ token: string }>("/me/share", { body: {} }),
    onSuccess: async (r) => {
      const url = `${window.location.origin}/p/${r.token}`;
      try {
        await navigator.clipboard.writeText(url);
        toast("Proof link copied", "success");
      } catch {
        window.prompt("Copy your proof link", url);
      }
    },
  });
}
