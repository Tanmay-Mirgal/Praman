import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { SessionState, SessionView } from "../schemas/types";

export const GENERATING: SessionState[] = ["GENERATING_APTITUDE", "GENERATING_CODING_TEST", "EVALUATING", "INTERVIEW_COMPLETED"];

/** The session, refreshed every 1.5 s while the server is working in the background. */
export function useSession(id: string) {
  return useQuery({
    queryKey: ["aimock", "session", id],
    queryFn: async () => (await api<{ session: SessionView }>(`/aimock/sessions/${id}`)).session,
    refetchInterval: (q) => (q.state.data && GENERATING.includes(q.state.data.state) ? 1500 : false),
  });
}
