"use client";
import { useQuery } from "@tanstack/react-query";
import { api, type BadgesView, type StudentDrive, type UpcomingInterview } from "@/lib/api";
import type { Dashboard } from "@/features/mock-interview/schemas/types";
import { useProfile } from "@/features/profile/hooks";
import { useRoadmap } from "@/features/roadmap/hooks";

/** Everything the command center shows. Only the profile and roadmap gate the page; the rest fill in as they arrive. */
export function useDashboard() {
  const profile = useProfile();
  const roadmap = useRoadmap();
  const drives = useQuery({ queryKey: ["my-drives"], queryFn: () => api<{ drives: StudentDrive[] }>("/me/drives") });
  const badges = useQuery({ queryKey: ["badges"], queryFn: () => api<BadgesView>("/me/badges") });
  const mock = useQuery({ queryKey: ["aimock", "dashboard"], queryFn: () => api<Dashboard>("/aimock/dashboard") });
  const interviews = useQuery({ queryKey: ["interviews"], queryFn: () => api<{ interviews: UpcomingInterview[] }>("/me/interviews") });

  const upcomingInterview = interviews.data?.interviews.find((i) => new Date(i.start) > new Date()) ?? null;
  return {
    profile: profile.data,
    roadmap: roadmap.data?.roadmap ?? null,
    ready: Boolean(profile.data) && !roadmap.isLoading,
    drives: drives.data?.drives,
    badges: badges.data,
    mock: mock.data,
    upcomingInterview,
  };
}
