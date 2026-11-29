"use client";
import { useEffect } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { Persona } from "@/features/mock-interview/schemas/types";
import { mediaStore } from "@/features/mock-interview/services/audio";
import { InterviewRoom } from "@/features/mock-interview/components/InterviewRoom";

interface Prep { persona: Persona }

export function RoomScreen() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  // The lobby either left a microphone or recorded the choice to go on with chat only.
  const m = mediaStore.get();
  const hasMic = Boolean(m.mic) || m.consent !== null;
  const prep = useQuery({ queryKey: ["aimock", "prep", id], queryFn: () => api<Prep>(`/aimock/sessions/${id}/interview/prep`), staleTime: Infinity, retry: false, gcTime: 0 });
  useEffect(() => {
    if (!hasMic) router.replace(`/student/practice/${id}/lobby`);
  }, [hasMic, id, router]);

  if (!hasMic) return null;
  if (prep.isError) {
    return (
      <div className="fixed inset-0 flex flex-col items-center justify-center gap-3 bg-[#0b0f1a] p-6 text-center text-white">
        <p>This interview is not open for joining right now.</p>
        <Link className="underline" href={`/student/practice/${id}`}>Back to the overview</Link>
      </div>
    );
  }
  if (!prep.data) return <div className="fixed inset-0 flex items-center justify-center bg-[#0b0f1a] text-sm text-white/70">Joining the room...</div>;
  return <InterviewRoom sessionId={id} persona={prep.data.persona as Persona & { name: string; title: string }} />;
}
