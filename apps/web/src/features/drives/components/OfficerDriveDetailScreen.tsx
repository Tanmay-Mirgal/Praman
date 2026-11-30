"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, type DriveCard } from "@/lib/api";
import { useToast } from "@/components/providers";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { Loading } from "@/components/shared/Loader";
import { PageHeader } from "@/components/shared/PageHeader";
import { fmtDay } from "@/components/wizard";
import type { ApplicantRow } from "../schemas/types";
import { AppealsPanel } from "@/features/appeals/components/AppealsPanel";
import { ApplicantsBoard } from "./ApplicantsBoard";
import { DeliveryPanel } from "./DeliveryPanel";

interface SlotSuggestion {
  applicationId: string;
  name: string;
  start: string | null;
  end: string | null;
}


const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

export function OfficerDriveDetailScreen() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const toast = useToast();
  const list = useQuery({ queryKey: ["drive-apps", id], queryFn: () => api<{ drive: DriveCard; applications: ApplicantRow[] }>(`/drives/${id}/applications`) });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["drive-apps", id] });
    qc.invalidateQueries({ queryKey: ["officer-dash"] });
  };

  const publish = useMutation({ mutationFn: () => api(`/drives/${id}/publish`, { body: {} }), onSuccess: () => { toast("Published to students", "success"); refresh(); } });
  const reject = useMutation({ mutationFn: (appId: string) => api(`/applications/${appId}/reject`, { body: {} }), onSuccess: refresh });

  // interviews
  const [slots, setSlots] = useState<SlotSuggestion[] | null>(null);
  const [batchLink, setBatchLink] = useState("");
  const [problems, setProblems] = useState<Array<{ applicationId: string; problems: string[] }>>([]);
  const suggest = useMutation({
    mutationFn: () => api<{ suggestions: SlotSuggestion[] }>(`/drives/${id}/slots/suggest`, { body: {} }),
    onSuccess: (r) => {
      setSlots(r.suggestions);
      setBatchLink(list.data?.drive.meetingUrl ?? "");
      setProblems([]);
    },
  });
  const confirm = useMutation({
    mutationFn: () => {
      const body = (slots ?? []).filter((s) => s.start && s.end).map((s) => ({ applicationId: s.applicationId, start: new Date(s.start!).toISOString(), end: new Date(s.end!).toISOString(), ...(batchLink.trim() ? { meetingUrl: batchLink.trim() } : {}) }));
      return api<{ scheduled: number; emailed: number; emailConfigured: boolean }>(`/drives/${id}/slots`, { body: { slots: body } });
    },
    onSuccess: (r) => {
      toast(r.emailed > 0 ? `Interviews published. ${r.emailed} student(s) were emailed a calendar invite.` : r.emailConfigured ? "Interviews published to students' calendars." : "Interviews published to students' calendars. Email is not set up on this server, so no invites were emailed.", "success");
      setSlots(null);
      refresh();
    },
    onError: (e) => {
      if (e instanceof ApiError && Array.isArray(e.details) && e.code === "slot_conflict") setProblems(e.details as typeof problems);
      else toast(e instanceof Error ? e.message : "Could not publish the interviews");
    },
  });
  const cancel = useMutation({ mutationFn: (slotId: string) => api(`/slots/${slotId}`, { method: "DELETE" }), onSuccess: refresh });

  if (!list.data) return <Loading />;
  const { drive, applications } = list.data;
  const nameOf = (appId: string) => applications.find((a) => a.id === appId)?.student.name ?? "Student";
  const shortlisted = applications.filter((a) => a.stage === "shortlisted");

  return (
    <>
      <PageHeader title={`${drive.company}: ${drive.roleTitle}`} hint={`Apply by ${fmtDay(drive.deadline)}. ${drive.status === "published" ? "Published to students." : "Draft: students cannot see it yet."}`}>
        <Button asChild variant="outline">
          <Link href={`/officer/drives/${id}/edit`}>Edit drive</Link>
        </Button>
        {drive.status === "draft" ? (
          <Button disabled={publish.isPending} onClick={() => publish.mutate()}>
            Publish drive
          </Button>
        ) : (
          <Button asChild variant="outline">
            <Link href="/officer/drives">All drives</Link>
          </Button>
        )}
      </PageHeader>

      <Card>
        <CardContent className="space-y-1 text-sm">
          <p>
            <b>Required:</b> {drive.requiredSkills.join(", ") || "none"} · <b>Preferred:</b> {drive.preferredSkills.join(", ") || "none"}
          </p>
          <p>
            <b>Academic rules:</b> {drive.minCgpa != null ? `CGPA at least ${drive.minCgpa}` : "no CGPA rule"}, {drive.maxBacklogs != null ? `at most ${drive.maxBacklogs} backlog(s)` : "no backlog rule"} (officer-confirmed records only)
          </p>
          <p>
            <b>Interviews:</b> {drive.interviewMinutes} min{drive.interviewer ? ` with ${drive.interviewer}` : ""}. {drive.availability.length} availability window(s).
          </p>
        </CardContent>
      </Card>

      <ApplicantsBoard driveId={id} defaultCtc={drive.ctcLpa ?? null} applications={applications} onReject={(appId) => reject.mutate(appId)} onCancelInterview={(slotId) => cancel.mutate(slotId)} />
      <AppealsPanel driveId={id} />
      <DeliveryPanel driveId={id} />

      <Card>
        <CardHeader>
          <CardTitle>Interviews</CardTitle>
          <p className="text-sm text-claim">Slots use the drive's interview length and availability. Conflicts for the student and the interviewer are checked again when you save.</p>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {shortlisted.length === 0 && !slots ? (
            <EmptyState compact title="Shortlisted students without an interview will appear here." />
          ) : (
            <Button variant="outline" disabled={suggest.isPending || shortlisted.length === 0} onClick={() => suggest.mutate()}>
              {suggest.isPending ? "Finding free times..." : `Suggest slots for ${shortlisted.length} shortlisted student(s)`}
            </Button>
          )}
          {slots && (
            <>
              <label className="block max-w-xl text-sm">
                <span className="mb-1 block text-muted-foreground">Meeting link students will use to join (https only)</span>
                <input type="url" className="w-full rounded-lg border border-line px-3 py-1.5" value={batchLink} onChange={(e) => setBatchLink(e.target.value)} placeholder="https://meet.google.com/abc-defg-hij" aria-label="Meeting link for these interviews" />
                {!batchLink.trim() && <span className="mt-1 block text-xs text-muted-foreground">No link yet: students will see the interview time and a note that the link will follow.</span>}
              </label>
              <ul className="space-y-2">
                {slots.map((s, i) => {
                  const bad = problems.find((p) => p.applicationId === s.applicationId);
                  return (
                    <li key={s.applicationId} className="rounded-lg border border-line bg-white p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <b className="w-40">{s.name || nameOf(s.applicationId)}</b>
                        {s.start ? (
                          <>
                            <input type="datetime-local" className="rounded-lg border border-line px-2 py-1" aria-label={`Start for ${nameOf(s.applicationId)}`} value={toLocalInput(s.start)} onChange={(e) => setSlots(slots.map((x, k) => (k === i ? { ...x, start: new Date(e.target.value).toISOString(), end: new Date(new Date(e.target.value).getTime() + (new Date(x.end!).getTime() - new Date(x.start!).getTime())).toISOString() } : x)))} />
                            <span className="text-claim">until {new Date(s.end!).toLocaleTimeString(undefined, { timeStyle: "short" })}</span>
                          </>
                        ) : (
                          <span className="text-lapse">No free slot in the availability windows. Add availability to this drive.</span>
                        )}
                      </div>
                      {bad && (
                        <ul className="mt-1 list-disc pl-5 text-alarm">
                          {bad.problems.map((p) => (
                            <li key={p}>{p}</li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
              <Button disabled={confirm.isPending || !slots.some((s) => s.start)} onClick={() => confirm.mutate()}>
                {confirm.isPending ? "Checking conflicts..." : "Confirm and publish to students"}
              </Button>
            </>
          )}
        </CardContent>
      </Card>
    </>
  );
}
