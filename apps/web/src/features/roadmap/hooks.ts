"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ProfileView, type RoadmapView } from "@/lib/api";

export const useRoadmap = () => useQuery({ queryKey: ["roadmap"], queryFn: () => api<{ roadmap: RoadmapView | null }>("/me/roadmap") });

export function useBuildRoadmap() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => api("/me/roadmap/generate", { body: {} }), onSuccess: () => qc.invalidateQueries({ queryKey: ["roadmap"] }) });
}

export interface NextAction {
  kind: "build_roadmap" | "continue_step" | "verify_skill" | "add_skills";
  title: string;
  detail: string;
  cta: string;
  href?: string;
  /** Roadmap progress, only for continue_step. */
  progress?: { done: number; total: number; percent: number };
}

/** One recommended thing to do next: the active roadmap step, else the next skill to verify. */
export function nextAction(profile: ProfileView, roadmap: RoadmapView | null): NextAction {
  if (!roadmap || roadmap.status === "failed") {
    return {
      kind: "build_roadmap",
      title: `Build your ${profile.user.targetRole ?? "placement"} roadmap`,
      detail: "A step-by-step plan from the work already on your profile. Takes up to a minute.",
      cta: "Build my roadmap",
    };
  }
  const step = roadmap.milestones.find((m) => m.id === roadmap.currentMilestoneId);
  if (step) {
    return {
      kind: "continue_step",
      title: `Step ${step.index + 1}: ${step.skill}`,
      detail: step.task.title,
      cta: "Continue step",
      href: "/student/roadmap",
      progress: roadmap.progress,
    };
  }
  if (profile.readiness.next) {
    return {
      kind: "verify_skill",
      title: `Verify ${profile.readiness.next}`,
      detail: "Roadmap finished. Pass a 10-question test with 80% or more to mark this skill Verified and earn a badge.",
      cta: `Start ${profile.readiness.next} test`,
      href: `/student/skills?skill=${encodeURIComponent(profile.readiness.next)}`,
    };
  }
  return { kind: "add_skills", title: "Add your skills", detail: "Your profile has no skills to verify yet.", cta: "Add skills", href: "/onboarding?step=3&edit=1" };
}
