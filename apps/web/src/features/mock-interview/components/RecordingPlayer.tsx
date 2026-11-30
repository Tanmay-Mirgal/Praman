"use client";
import { API_URL } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { retryUpload, useRecordingStatus } from "../services/recordingUploader";

/**
 * Replay of the stored interview audio (only if the student opted in), plus the state of an upload that is still running.
 * The upload itself lives outside React, so it carries on while the student moves between pages.
 */
export function RecordingPlayer({ sessionId, available, bytes }: { sessionId: string; available: boolean; bytes?: number }) {
  const rec = useRecordingStatus(sessionId);
  if (rec.status === "saving") return <p className="text-sm text-muted-foreground" role="status">Saving recording...</p>;
  if (rec.status === "failed") {
    return (
      <p className="flex flex-wrap items-center gap-2 text-sm text-blocked" role="alert">
        {rec.error ?? "The recording could not be saved."}
        <Button size="sm" variant="outline" onClick={() => void retryUpload()}>Try again</Button>
      </p>
    );
  }
  if (!available) return null;
  return (
    <div className="space-y-1">
      {/* credentials are needed in development, where the API is on another origin */}
      <audio controls preload="none" crossOrigin="use-credentials" className="w-full" src={`${API_URL}/aimock/sessions/${sessionId}/interview/recording`} aria-label="Interview recording" />
      {bytes ? <p className="text-xs text-muted-foreground">{(bytes / 1024 / 1024).toFixed(1)} MB, stored privately. Delete the attempt to remove it.</p> : null}
    </div>
  );
}
