import { api } from "@/lib/api";
import type { OfficerAppeal } from "../schemas/types";

export const fileAppeal = (driveId: string, body: { ruleId: string; reason: string }) => api<{ appeal: { id: string } }>(`/me/drives/${driveId}/appeals`, { body });
export const withdrawAppeal = (id: string) => api(`/me/appeals/${id}`, { method: "DELETE" });
export const fetchDriveAppeals = (driveId: string) => api<{ appeals: OfficerAppeal[] }>(`/drives/${driveId}/appeals`);
export const decideAppeal = (id: string, body: { decision: "accept" | "reject"; note?: string }) => api<{ appeal: OfficerAppeal; notified: boolean }>(`/appeals/${id}/decide`, { body });
