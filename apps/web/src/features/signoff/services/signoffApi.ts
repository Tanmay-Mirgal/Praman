import { api } from "@/lib/api";
import type { Signoff, SignoffStatus } from "../schemas/types";

export const fetchMySignoffs = () => api<{ signoffs: Signoff[] }>("/me/signoffs");
export const requestSignoff = (body: { skill: string; note?: string }) => api<{ signoff: Signoff }>("/me/signoffs", { body });
export const withdrawSignoff = (id: string) => api<{ signoff: Signoff }>(`/me/signoffs/${id}`, { method: "DELETE" });
export const fetchSignoffQueue = (status: SignoffStatus) => api<{ signoffs: Signoff[] }>(`/officer/signoffs?status=${status}`);
export const decideSignoff = (id: string, body: { decision: "approve" | "decline"; note?: string }) => api<{ signoff: Signoff }>(`/officer/signoffs/${id}/decide`, { body });
