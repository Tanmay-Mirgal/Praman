"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, uploadPdf, type DriveCard } from "@/lib/api";
import { useToast } from "@/components/providers";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/shared/PageHeader";
import { Field, TagInput } from "@/components/wizard";

interface Suggest {
  required: string[];
  preferred: string[];
  source: "ai" | "template" | "officer";
}
/** What POST /drives/parse-jd returns (structured output from the model, normalised by the server). Nothing is saved by it. */
interface Parsed {
  mustHave: string[];
  goodToHave: string[];
  minCgpa: number | null;
  maxBacklogs: number | null;
  allowedBranches: string[];
  ctcLpa: number | null;
  text?: string;
}
interface Window {
  start: string;
  end: string;
}

const p2 = (n: number) => String(n).padStart(2, "0");
const toDate = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
};
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return `${toDate(iso)}T${p2(d.getHours())}:${p2(d.getMinutes())}`;
};

/** One form for creating and editing a drive. In edit mode the criteria are already filled in and shown. */
export function DriveForm({ initial, applications = 0 }: { initial?: DriveCard; applications?: number }) {
  const editing = Boolean(initial);
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const [company, setCompany] = useState(initial?.company ?? "");
  const [roleTitle, setRoleTitle] = useState(initial?.roleTitle ?? "");
  const [jdText, setJdText] = useState(initial?.jdText ?? "");
  const [deadline, setDeadline] = useState(toDate(initial?.deadline ?? null));
  const [minutes, setMinutes] = useState(String(initial?.interviewMinutes ?? 30));
  const [interviewer, setInterviewer] = useState(initial?.interviewer ?? "");
  const [meetingUrl, setMeetingUrl] = useState(initial?.meetingUrl ?? "");
  const [windows, setWindows] = useState<Window[]>(initial?.availability.length ? initial.availability.map((w) => ({ start: toLocalInput(w.start), end: toLocalInput(w.end) })) : [{ start: "", end: "" }]);
  const [reviewed, setReviewed] = useState<Suggest | null>(initial ? { required: initial.requiredSkills, preferred: initial.preferredSkills, source: "officer" } : null);
  const [required, setRequired] = useState<string[]>(initial?.requiredSkills ?? []);
  const [preferred, setPreferred] = useState<string[]>(initial?.preferredSkills ?? []);
  const [minCgpa, setMinCgpa] = useState(initial?.minCgpa != null ? String(initial.minCgpa) : "");
  const [maxBacklogs, setMaxBacklogs] = useState(initial?.maxBacklogs != null ? String(initial.maxBacklogs) : "");

  const [branches, setBranches] = useState<string[]>(initial?.allowedBranches ?? []);
  const [ctc, setCtc] = useState(initial?.ctcLpa != null ? String(initial.ctcLpa) : "");
  const applyParsed = (r: Parsed) => {
    setReviewed({ required: r.mustHave, preferred: r.goodToHave, source: "ai" });
    setRequired(r.mustHave);
    setPreferred(r.goodToHave);
    if (r.minCgpa !== null) setMinCgpa(String(r.minCgpa));
    if (r.maxBacklogs !== null) setMaxBacklogs(String(r.maxBacklogs));
    if (r.allowedBranches.length) setBranches(r.allowedBranches);
    if (r.ctcLpa !== null) setCtc(String(r.ctcLpa));
    if (r.text) setJdText(r.text);
  };
  const analyze = useMutation({
    // The structured parser first; without a model the older offline keyword suggestions still work and are labelled as such.
    mutationFn: async () => {
      try {
        return { parsed: await api<Parsed>("/drives/parse-jd", { body: { jdText } }) };
      } catch {
        return { legacy: await api<Suggest>("/drives/analyze", { body: { jdText } }) };
      }
    },
    onSuccess: (r) => {
      if ("parsed" in r && r.parsed) return applyParsed(r.parsed);
      if ("legacy" in r && r.legacy) {
        setReviewed(r.legacy);
        setRequired(r.legacy.required);
        setPreferred(r.legacy.preferred);
      }
    },
  });
  const importPdf = useMutation({ mutationFn: (file: File) => uploadPdf<Parsed>("/drives/parse-jd", file), onSuccess: applyParsed, onError: (e) => toast(e instanceof Error ? e.message : "Could not read that PDF") });
  const basicsOk = company.trim() && roleTitle.trim() && jdText.trim().length >= 20 && deadline;

  const fields = () => ({
    company,
    roleTitle,
    jdText,
    deadline: new Date(`${deadline}T23:59:00`).toISOString(),
    interviewMinutes: Number(minutes),
    interviewer,
    meetingUrl: meetingUrl.trim(),
    availability: windows.filter((w) => w.start && w.end).map((w) => ({ start: new Date(w.start).toISOString(), end: new Date(w.end).toISOString() })),
    requiredSkills: required,
    preferredSkills: preferred,
    minCgpa: minCgpa === "" ? null : Number(minCgpa),
    maxBacklogs: maxBacklogs === "" ? null : Number(maxBacklogs),
    allowedBranches: branches,
    ctcLpa: ctc === "" ? null : Number(ctc),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["officer-drives"] });
    qc.invalidateQueries({ queryKey: ["officer-dash"] });
    if (initial) qc.invalidateQueries({ queryKey: ["drive-apps", initial.id] });
  };

  const create = useMutation({
    mutationFn: (publish: boolean) => api<{ drive: { id: string } }>("/drives", { body: { ...fields(), publish, suggestedBy: reviewed ? reviewed.source : "officer" } }),
    onSuccess: (r, publish) => {
      toast(publish ? "Drive published to students" : "Draft saved", "success");
      refresh();
      router.push(`/officer/drives/${r.drive.id}`);
    },
  });

  const save = useMutation({
    mutationFn: async (publish: boolean) => {
      await api(`/drives/${initial!.id}`, { method: "PATCH", body: fields() });
      if (publish) await api(`/drives/${initial!.id}/publish`, { body: {} });
    },
    onSuccess: (_r, publish) => {
      toast(publish ? "Saved and published to students" : "Changes saved", "success");
      refresh();
      router.push(`/officer/drives/${initial!.id}`);
    },
  });
  const busy = create.isPending || save.isPending;

  return (
    <>
      <PageHeader
        title={editing ? `Edit ${initial!.company}: ${initial!.roleTitle}` : "Create a drive"}
        hint={editing ? "Change any detail, then save. Students see the updated drive straight away." : "1. Describe the drive. 2. Review the suggested requirements. 3. Publish."}
      />
      {editing && applications > 0 && (
        <p className="rounded-lg bg-lapse-soft p-3 text-sm text-lapse">
          {applications} student(s) already applied. They are checked against the updated rules from now on. Their application records stay as they were when they applied.
        </p>
      )}
      <Card>
        <CardContent className="space-y-3">
          <h2 className="text-lg font-semibold">1. Drive details</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Company">
              <Input value={company} onChange={(e) => setCompany(e.target.value)} />
            </Field>
            <Field label="Role">
              <Input value={roleTitle} onChange={(e) => setRoleTitle(e.target.value)} />
            </Field>
          </div>
          <Field label="Job description" hint="Paste the full text. It is only used to suggest skills.">
            <Textarea rows={7} value={jdText} onChange={(e) => setJdText(e.target.value)} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Application deadline">
              <Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
            </Field>
            <Field label="Interview length (minutes)">
              <Input type="number" min={10} max={180} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
            </Field>
            <Field label="Interviewer (for conflict checks)">
              <Input value={interviewer} onChange={(e) => setInterviewer(e.target.value)} placeholder="e.g. Ms. Kapoor" />
            </Field>
          </div>
          <Field label="Interview meeting link (Google Meet, Zoom or Teams)">
            <Input type="url" value={meetingUrl} onChange={(e) => setMeetingUrl(e.target.value)} placeholder="https://meet.google.com/abc-defg-hij" />
            <p className="mt-1 text-xs text-muted-foreground">Students see a Join button for this link on their calendar. Must start with https://. You can change it for one batch when you schedule.</p>
          </Field>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Interview availability</legend>
            {windows.map((w, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
                <Input type="datetime-local" className="w-auto" aria-label={`Window ${i + 1} start`} value={w.start} onChange={(e) => setWindows(windows.map((x, k) => (k === i ? { ...x, start: e.target.value } : x)))} />
                to
                <Input type="datetime-local" className="w-auto" aria-label={`Window ${i + 1} end`} value={w.end} onChange={(e) => setWindows(windows.map((x, k) => (k === i ? { ...x, end: e.target.value } : x)))} />
                {windows.length > 1 && (
                  <Button variant="ghost" onClick={() => setWindows(windows.filter((_, k) => k !== i))}>
                    Remove
                  </Button>
                )}
              </div>
            ))}
            <Button variant="outline" onClick={() => setWindows([...windows, { start: "", end: "" }])}>
              Add another window
            </Button>
          </fieldset>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant={editing ? "outline" : "default"} disabled={!basicsOk || analyze.isPending} onClick={() => analyze.mutate()}>
              {analyze.isPending ? "Reading the job description..." : editing ? "Re-read the job description" : reviewed ? "Read it again" : "Read must-have and good-to-have skills"}
            </Button>
            <label className="text-sm text-muted-foreground">
              <span className="mr-2">or upload the JD as a PDF</span>
              <input type="file" accept="application/pdf" disabled={importPdf.isPending} onChange={(e) => { const f = e.target.files?.[0]; if (f) importPdf.mutate(f); e.target.value = ""; }} />
            </label>
            {importPdf.isPending && <span role="status" className="text-sm text-muted-foreground">Reading the PDF...</span>}
          </div>
        </CardContent>
      </Card>

      {reviewed && (
        <Card>
          <CardContent className="space-y-3">
            <h2 className="text-lg font-semibold">2. {editing ? "Criteria" : "Review the criteria"}</h2>
            {!editing && (
              <p className="rounded-lg bg-evid-soft p-2 text-sm text-evid">
                {reviewed.source === "ai" ? "Parsed by an AI model. Check every field: the model can misread a job description." : "Skills were suggested by Praman's offline keyword template (no AI model is configured)."} Nothing is published until you
                confirm. Students are checked only against what you publish here.
              </p>
            )}
            <Field label="Must-have skills" hint="The 3 to 5 skills the job really needs. Students are matched on these: verified counts fully, project-backed 70%, claimed 25%.">
              <TagInput value={required} onChange={setRequired} />
              {required.length > 5 && <p className="mt-1 text-sm text-lapse">More than 5 must-have skills makes a good match hard to reach. Consider moving some to good-to-have.</p>}
            </Field>
            <Field label="Good-to-have skills" hint="Used only to rank. They never block anyone.">
              <TagInput value={preferred} onChange={setPreferred} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Minimum CGPA (optional)" hint="Checked against officer-confirmed records only.">
                <Input type="number" step="0.1" min={0} max={10} value={minCgpa} onChange={(e) => setMinCgpa(e.target.value)} />
              </Field>
              <Field label="Maximum active backlogs (optional)">
                <Input type="number" min={0} value={maxBacklogs} onChange={(e) => setMaxBacklogs(e.target.value)} />
              </Field>
              <Field label="Open to branches (optional)" hint="Leave empty for every branch. A student whose branch cannot be matched is flagged for you, not rejected.">
                <TagInput value={branches} onChange={setBranches} />
              </Field>
              <Field label="CTC in lakhs per annum (optional)" hint="Shown to students and used for their CTC filter.">
                <Input type="number" min={0} step="0.5" value={ctc} onChange={(e) => setCtc(e.target.value)} />
              </Field>
            </div>
            <div className="flex flex-wrap gap-2">
              {editing ? (
                <>
                  <Button disabled={busy || !basicsOk} onClick={() => save.mutate(false)}>
                    {save.isPending ? "Saving..." : "Save changes"}
                  </Button>
                  {initial!.status === "draft" && (
                    <Button variant="outline" disabled={busy || !basicsOk} onClick={() => save.mutate(true)}>
                      Save and publish
                    </Button>
                  )}
                  <Button variant="ghost" disabled={busy} onClick={() => router.push(`/officer/drives/${initial!.id}`)}>
                    Cancel
                  </Button>
                </>
              ) : (
                <>
                  <Button disabled={busy} onClick={() => create.mutate(true)}>
                    {create.isPending ? "Saving..." : "3. Confirm and publish"}
                  </Button>
                  <Button variant="outline" disabled={busy} onClick={() => create.mutate(false)}>
                    Save as draft
                  </Button>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </>
  );
}
