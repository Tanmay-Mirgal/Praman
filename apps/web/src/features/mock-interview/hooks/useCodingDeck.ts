import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { CodingDeck } from "../schemas/types";

/**
 * The coding challenges. The round opens after the first one is validated; later ones are appended in the background, so
 * this polls quietly while the server says it is still generating. Off until the round is in progress.
 */
export function useCodingDeck(sessionId: string, enabled: boolean) {
  const q = useQuery({
    queryKey: ["aimock", "coding", sessionId],
    queryFn: () => api<CodingDeck>(`/aimock/sessions/${sessionId}/coding`),
    enabled,
    staleTime: Infinity,
    gcTime: 0,
    refetchInterval: (query) => (query.state.data?.generation.status === "generating" ? 3000 : false),
  });
  return { deck: q.data, isLoading: enabled && q.isLoading };
}
