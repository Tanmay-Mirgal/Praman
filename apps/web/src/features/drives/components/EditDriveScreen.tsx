"use client";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api, type DriveCard } from "@/lib/api";
import { DriveForm } from "@/features/drives/components/DriveForm";
import { Loading } from "@/components/shared/Loader";

export function EditDriveScreen() {
  const { id } = useParams<{ id: string }>();
  const q = useQuery({ queryKey: ["drive-apps", id], queryFn: () => api<{ drive: DriveCard; applications: unknown[] }>(`/drives/${id}/applications`) });
  if (!q.data) return <Loading />;
  // key: a fresh form each time the drive loads, so fields always start from the saved values
  return <DriveForm key={q.data.drive.id} initial={q.data.drive} applications={q.data.applications.length} />;
}
