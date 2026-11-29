import { API_URL, api } from "@/lib/api";
import type { ConfirmResult, EmailBatchView, Preview, Proof } from "../schemas/types";

export const fetchProof = (driveId: string, appId: string) => api<Proof>(`/drives/${driveId}/applications/${appId}/proof`);
export const previewShortlist = (driveId: string, applicationIds: string[]) => api<Preview>(`/drives/${driveId}/shortlist/preview`, { body: { applicationIds } });
export const confirmShortlist = (driveId: string, body: { applicationIds: string[]; subject?: string; note?: string; notify: boolean }) => api<ConfirmResult>(`/drives/${driveId}/shortlist/confirm`, { body });
export const fetchEmailBatches = (driveId: string) => api<{ batches: EmailBatchView[] }>(`/drives/${driveId}/email-batches`);
export const retryFailedEmails = (batchId: string) => api<{ retried: number }>(`/email-batches/${batchId}/retry-failed`, { body: {} });

/** Downloads the selection as a CSV (the server neutralises spreadsheet formulas). */
export async function downloadShortlistCsv(driveId: string, applicationIds: string[]): Promise<void> {
  const res = await fetch(`${API_URL}/drives/${driveId}/shortlist/export`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ applicationIds }) });
  if (!res.ok) throw new Error("Could not export the shortlist");
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = "shortlist.csv";
  a.click();
  URL.revokeObjectURL(url);
}
