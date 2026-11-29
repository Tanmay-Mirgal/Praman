"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, type DriveCard, type Eligibility } from "@/lib/api";
import { useToast } from "@/components/providers";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { Loading } from "@/components/shared/Loader";
import { PageHeader } from "@/components/shared/PageHeader";
import { Table, Td, Th } from "@/components/ui/table";
import { fmtDate, fmtDay } from "@/components/wizard";

interface AppRow {
  id: string;
  stage: string;
  appliedAt: string;
  verdictAtApply: string | null;
  proposal: { score: number; reasons: string[] } | null;
  student: { id: string; name: string; branch: string | null; gradYear: number | null };
  eligibility: Eligibility;
  interview: { id: string; start: string; end: string } | null;
}
interface Proposal {
  proposed: Array<{ applicationId: string; name: string; score: number; reasons: string[]; needsConfirmation: boolean }>;
  excluded: Array<{ applicationId: string; name: string; reason: string }>;
  sampleSize: number;
}
interface SlotSuggestion {
  applicationId: string;
  name: string;
  start: string | null;
  end: string | null;
}

const STAGE: Record<string, string> = { applied: "Applied", shortlisted: "Shortlisted", interview_scheduled: "Interview scheduled", rejected: "Rejected", withdrawn: "Withdrawn" };
const VERDICT = { eligible: ["verified", "Eligible"], needs_confirmation: ["attention", "Needs confirmation"], not_eligible: ["blocked", "Not eligible"] } as const;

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
  const list = useQuery({ queryKey: ["drive-apps", id], queryFn: () => api<{ drive: DriveCard; applications: AppRow[] }>(`/drives/${id}/applications`) });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["drive-apps", id] });
    qc.invalidateQueries({ queryKey: ["officer-dash"] });
  };

  const publish = useMutation({ mutationFn: () => api(`/drives/${id}/publish`, { body: {} }), onSuccess: () => { toast("Published to students", "success"); refresh(); } });
  const reject = useMutation({ mutationFn: (appId: string) => api(`/applications/${appId}/reject`, { body: {} }), onSuccess: refresh });

  // shortlist
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const propose = useMutation({
    mutationFn: () => api<Proposal>(`/drives/${id}/shortlist/propose`, { body: {} }),
    onSuccess: (r) => {
      setProposal(r);
      setChosen(new Set(r.proposed.map((p) => p.applicationId)));
    },
  });
  const approve = useMutation({
    mutationFn: () => api(`/drives/${id}/shortlist/approve`, { body: { applicationIds: [...chosen] } }),
    onSuccess: () => {
      toast("Shortlist approved", "success");
      setProposal(null);
      refresh();
    },
  });

  // interviews
  const [slots, setSlots] = useState<SlotSuggestion[] | null>(null);
  const [problems, setProblems] = useState<Array<{ applicationId: string; problems: string[] }>>([]);
  const suggest = useMutation({
    mutationFn: () => api<{ suggestions: SlotSuggestion[] }>(`/drives/${id}/slots/suggest`, { body: {} }),
    onSuccess: (r) => {
      setSlots(r.suggestions);
      setProblems([]);
    },
  });
  const confirm = useMutation({
    mutationFn: () => {
      const body = (slots ?? []).filter((s) => s.start && s.end).map((s) => ({ applicationId: s.applicationId, start: new Date(s.start!).toISOString(), end: new Date(s.end!).toISOString() }));
      return api(`/drives/${id}/slots`, { body: { slots: body } });
    },
    onSuccess: () => {
      toast("Interview slots published to students", "success");
      setSlots(null);
      refresh();
    },
    onError: (e) => {
      if (e instanceof ApiError && Array.isArray(e.details)) setProblems(e.details as typeof problems);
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

      <Card>
        <CardHeader>
          <CardTitle>Applications ({applications.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {applications.length === 0 ? (
            <EmptyState compact title="No applications yet." />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Student</Th>
                  <Th>Eligibility now</Th>
                  <Th>Stage</Th>
                  <Th>Interview</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {applications.map((a) => {
                  const [tone, label] = VERDICT[a.eligibility.verdict];
                  return (
                    <tr key={a.id}>
                      <Td>
                        <Link className="underline" href={`/officer/students/${a.student.id}`}>
                          {a.student.name}
                        </Link>
                        <span className="block text-xs text-claim">{[a.student.branch, a.student.gradYear].filter(Boolean).join(" · ")}</span>
                      </Td>
                      <Td>
                        <Badge variant={tone}>{label}</Badge>
                        <span className="mt-0.5 block max-w-xs text-xs text-claim">
                          Required: {a.eligibility.required.filter((r) => r.matched).length}/{a.eligibility.required.length}
                        </span>
                      </Td>
                      <Td>{STAGE[a.stage] ?? a.stage}</Td>
                      <Td>
                        {a.interview ? (
                          <>
                            {fmtDate(a.interview.start)}{" "}
                            <Button variant="link" size="sm" className="text-xs" onClick={() => cancel.mutate(a.interview!.id)}>
                              cancel
                            </Button>
                          </>
                        ) : (
                          "-"
                        )}
                      </Td>
                      <Td>
                        {["applied", "shortlisted"].includes(a.stage) && (
                          <Button variant="ghost" onClick={() => reject.mutate(a.id)}>
                            Reject
                          </Button>
                        )}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Shortlist</CardTitle>
          <p className="text-sm text-claim">Built strictly from verified skills: a student is proposed only when every required skill is Verified. Each line says why. Nothing changes until you approve.</p>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <Button variant="outline" disabled={propose.isPending} onClick={() => propose.mutate()}>
            {propose.isPending ? "Working..." : "Propose a shortlist"}
          </Button>
          {proposal && (
            <>
              <p className="text-claim">Based on {proposal.sampleSize} application(s) still at the Applied stage.</p>
              {proposal.proposed.length === 0 && <EmptyState compact title="No applicant has every required skill verified yet. Open a student, review their evidence and confirm a skill, or wait for their assessments." />}
              <ul className="space-y-2">
                {proposal.proposed.map((p) => (
                  <li key={p.applicationId} className="rounded-lg border border-line bg-white p-3">
                    <label className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={chosen.has(p.applicationId)}
                        onChange={(e) =>
                          setChosen((c) => {
                            const n = new Set(c);
                            if (e.target.checked) n.add(p.applicationId);
                            else n.delete(p.applicationId);
                            return n;
                          })
                        }
                      />
                      <span>
                        <b>{p.name}</b> <Badge>{`score ${p.score}`}</Badge> {p.needsConfirmation && <Badge variant="attention">Records need confirmation</Badge>}
                        <ul className="mt-1 list-disc pl-5 text-claim">
                          {p.reasons.map((r, i) => (
                            <li key={i}>{r}</li>
                          ))}
                        </ul>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              {proposal.excluded.length > 0 && (
                <details>
                  <summary className="cursor-pointer text-claim">{proposal.excluded.length} not proposed (required skills not verified, or not eligible)</summary>
                  <ul className="mt-1 list-disc pl-5 text-claim">
                    {proposal.excluded.map((x) => (
                      <li key={x.applicationId}>
                        {x.name}: {x.reason}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {proposal.proposed.length > 0 && (
                <Button disabled={chosen.size === 0 || approve.isPending} onClick={() => approve.mutate()}>
                  Approve {chosen.size} for the shortlist
                </Button>
              )}
            </>
          )}
        </CardContent>
      </Card>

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
