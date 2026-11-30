"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/shared/EmptyState";
import { fmtDate } from "@/components/wizard";
import { BUCKET_LABEL, type ApplicantRow, type Bucket } from "../schemas/types";
import { ApplicantProofDrawer } from "./ApplicantProofDrawer";
import { RecordOfferDialog } from "./RecordOfferDialog";
import { ShortlistApprovalDialog } from "./ShortlistApprovalDialog";

const BUCKET_DOT: Record<Bucket, string> = { auto_shortlisted: "bg-verified", borderline: "bg-progress", below_threshold: "bg-unverified" };
const ORDER: Bucket[] = ["auto_shortlisted", "borderline", "below_threshold"];
const STAGE: Record<string, string> = { applied: "Applied", shortlisted: "Shortlisted", interview_scheduled: "Interview scheduled", rejected: "Rejected", withdrawn: "Withdrawn", interviewed: "Interviewed", offered: "Offered", joined: "Joined" };

/**
 * Applicants grouped into Auto-shortlisted, Borderline and Below threshold, best match first. Selecting people and
 * approving opens the review dialog; nothing is emailed from here directly.
 */
export function ApplicantsBoard({ driveId, applications, defaultCtc = null, onReject, onCancelInterview }: { driveId: string; applications: ApplicantRow[]; defaultCtc?: number | null; onReject: (id: string) => void; onCancelInterview: (slotId: string) => void }) {
  const open = useMemo(() => applications.filter((a) => a.stage === "applied"), [applications]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(open.filter((a) => a.match.bucket === "auto_shortlisted").map((a) => a.id)));
  const [proof, setProof] = useState<string | null>(null);
  const [review, setReview] = useState<string[] | null>(null);
  const [offerFor, setOfferFor] = useState<ApplicantRow | null>(null);
  const [topN, setTopN] = useState("5");
  const groups = ORDER.map((b) => ({ bucket: b, rows: applications.filter((a) => a.match.bucket === b) }));
  const toggle = (id: string, on: boolean) => setSelected((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Applicants ({applications.length})</CardTitle>
        <p className="text-sm text-muted-foreground">Sorted by match to the must-have skills. Open a name to see the proof. Approving always shows a review first.</p>
      </CardHeader>
      <CardContent className="space-y-5">
        {applications.length === 0 ? (
          <EmptyState compact title="No applications yet. Students who are ready for this drive appear here." />
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-2">
              <Button disabled={selected.size === 0} onClick={() => setReview([...selected])}>Approve shortlist ({selected.size})</Button>
              <label className="flex items-center gap-2 text-sm">
                <span className="text-muted-foreground">Top</span>
                <Input type="number" min={1} max={200} value={topN} onChange={(e) => setTopN(e.target.value)} className="w-20" aria-label="Number of top applicants" />
                <Button variant="outline" disabled={open.length === 0 || !Number(topN)} onClick={() => setReview(open.slice(0, Number(topN)).map((a) => a.id))}>Approve top {Number(topN) || "N"}</Button>
              </label>
            </div>
            {groups.map(({ bucket, rows }) => (
              <section key={bucket} aria-label={BUCKET_LABEL[bucket]}>
                <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                  <i aria-hidden className={`size-2 rounded-full ${BUCKET_DOT[bucket]}`} />
                  {BUCKET_LABEL[bucket]} <span className="metric text-muted-foreground">{rows.length}</span>
                </h3>
                {rows.length === 0 ? (
                  <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">No applicants in this group.</p>
                ) : (
                  <ul className="divide-y rounded-lg border bg-card">
                    {rows.map((a) => (
                      <li key={a.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm transition-colors hover:bg-surface/60">
                        <input type="checkbox" aria-label={`Select ${a.student.name}`} disabled={a.stage !== "applied"} checked={selected.has(a.id)} onChange={(e) => toggle(a.id, e.target.checked)} />
                        <button type="button" onClick={() => setProof(a.id)} className="min-w-0 flex-1 text-left">
                          <span className="block truncate font-medium underline-offset-2 hover:underline">{a.student.name}</span>
                          <span className="block text-xs text-muted-foreground">
                            {[a.student.branch, a.student.gradYear].filter(Boolean).join(" · ")}
                            {a.match.missingMustHaves.length ? ` · missing ${a.match.missingMustHaves.join(", ")}` : ""}
                          </span>
                        </button>
                        {a.match.academics === "needs_confirmation" && <Badge variant="attention">Academics unconfirmed</Badge>}
                        <span className="metric w-14 text-right font-medium">{Math.round(a.match.score)}%</span>
                        <Badge variant={a.offer?.status === "accepted" ? "verified" : a.offer?.status === "declined" ? "blocked" : "neutral"}>{STAGE[a.stage] ?? a.stage}</Badge>
                        {a.offer && <span className="metric text-xs text-muted-foreground">{a.offer.ctcLpa} LPA · {a.offer.status}</span>}
                        {["interview_scheduled", "offered"].includes(a.stage) && (
                          <Button variant="outline" size="sm" onClick={() => setOfferFor(a)}>{a.offer ? "Update offer" : "Record offer"}</Button>
                        )}
                        {a.interview && (
                          <span className="text-xs text-muted-foreground">
                            {fmtDate(a.interview.start)} <Button variant="link" size="sm" className="text-xs" onClick={() => onCancelInterview(a.interview!.id)}>cancel</Button>
                          </span>
                        )}
                        <Link className="text-xs underline" href={`/officer/students/${a.student.id}`}>Profile</Link>
                        {["applied", "shortlisted"].includes(a.stage) && <Button variant="ghost" size="sm" onClick={() => onReject(a.id)}>Reject</Button>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </>
        )}
      </CardContent>
      <ApplicantProofDrawer driveId={driveId} appId={proof} onClose={() => setProof(null)} />
      <ShortlistApprovalDialog driveId={driveId} ids={review} onClose={() => setReview(null)} />
      <RecordOfferDialog driveId={driveId} row={offerFor} defaultCtc={defaultCtc} onClose={() => setOfferFor(null)} />
    </Card>
  );
}
