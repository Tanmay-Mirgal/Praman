import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { AptitudeDeck } from "../schemas/types";

/**
 * The aptitude deck. The round opens after the first batch of questions; while the server is still writing the rest this
 * polls quietly, so new questions appear without the student waiting or losing their place.
 */
export function useAptitudeDeck(sessionId: string) {
  const q = useQuery({
    queryKey: ["aimock", "exam", sessionId],
    queryFn: () => api<AptitudeDeck>(`/aimock/sessions/${sessionId}/aptitude`),
    staleTime: Infinity,
    gcTime: 0,
    refetchInterval: (query) => (query.state.data?.generation?.status === "generating" ? 2500 : false),
  });
  const deck = q.data;
  const questions = deck?.questions ?? [];
  const generation = deck?.generation;
  const preparing = generation?.status === "generating";
  /** What the student should see as "of N": the planned total while more are coming, otherwise what exists. */
  const expectedTotal = generation && preparing ? Math.max(generation.target, questions.length) : questions.length;
  return { deck, isLoading: q.isLoading, questions, generation, preparing, expectedTotal };
}
