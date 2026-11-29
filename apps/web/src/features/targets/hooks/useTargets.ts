import { useQuery } from "@tanstack/react-query";
import { fetchTargets } from "../services/targetsApi";

/** Companies hiring now, best fit first, each with the student's skill gap. */
export function useTargets() {
  const q = useQuery({ queryKey: ["student-targets"], queryFn: fetchTargets });
  return { companies: q.data?.companies ?? [], isLoading: q.isLoading, error: q.error };
}
