"use client";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type AchievementView, type ProfileView } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Field, ReadingResume, StepFrame, TagInput, useResumeSuggestions, type StepProps } from "@/components/wizard";

interface Draft {
  id?: string;
  kind: string;
  title: string;
  organization: string;
  date: string;
  description: string;
  link: string;
  skills: string[];
}
const KINDS = ["hackathon", "certification", "internship", "award", "research", "other"];
const EMPTY: Draft = { kind: "hackathon", title: "", organization: "", date: "", description: "", link: "", skills: [] };
const toInput = (a: AchievementView): Draft => ({ id: a.id, kind: a.kind, title: a.title, organization: a.organization, date: a.date, description: a.description, link: a.link, skills: a.skills });
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

interface Suggestions {
  source?: "ai" | "rules";
  pending?: boolean;
  achievements: Array<{ kind: string; title: string; description: string; skills: string[] }>;
}

export function AchievementsStep({ profile, next, back, editing }: StepProps) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Draft | null>(null);
  const save = useMutation({
    mutationFn: (achievements: Draft[]) => api<ProfileView>("/me/profile/achievements", { method: "PUT", body: { achievements } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["profile"] }),
  });
  const mark = useMutation({ mutationFn: () => api("/me/onboarding/step", { body: { step: 5 } }), onSuccess: () => qc.invalidateQueries({ queryKey: ["profile"] }) });
  const sugg = useResumeSuggestions<Suggestions>();
  const list = profile.achievements.map(toInput);

  const saveDraft = async () => {
    if (!draft) return;
    const item = draft;
    await save.mutateAsync(item.id ? list.map((a) => (a.id === item.id ? item : a)) : [...list, item]);
    setDraft(null);
  };
  const unused = (sugg.data?.achievements ?? []).filter((s) => !profile.achievements.some((a) => norm(a.title) === norm(s.title)));

  return (
    <StepFrame
      step={5}
      total={7}
      title="Your achievements"
      hint="Hackathons, certifications, internships, awards, research or anything else you are proud of. You can skip this and add them later."
      onBack={back}
      busy={save.isPending || mark.isPending}
      onContinue={async () => {
        await mark.mutateAsync();
        next();
      }}
      continueLabel={editing ? "Save and return to review" : profile.achievements.length ? "Continue" : "Skip for now"}
    >
      {profile.achievements.length === 0 && !draft && <EmptyState compact title="No achievements added yet." />}
      {profile.achievements.map((a) => (
        <div key={a.id} className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-line bg-white p-3 text-sm">
          <div>
            <p className="font-medium">
              {a.title} <Badge>{a.kind}</Badge>
            </p>
            <p className="text-claim">{[a.organization, a.date].filter(Boolean).join(" · ")}</p>
            {a.description && <p className="text-claim">{a.description}</p>}
          </div>
          <div className="flex gap-1">
            <Button variant="ghost" onClick={() => setDraft(toInput(a))}>
              Edit
            </Button>
            <Button variant="ghost" onClick={() => save.mutate(list.filter((x) => x.id !== a.id))}>
              Remove
            </Button>
          </div>
        </div>
      ))}

      {draft ? (
        <Card>
          <CardContent className="space-y-3">
            <h2 className="text-lg font-semibold">{draft.id ? "Edit achievement" : "Add an achievement"}</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Type">
                <Select className="w-full" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })}>
                  {KINDS.map((k) => (
                    <option key={k} value={k}>
                      {k[0].toUpperCase() + k.slice(1)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Date (optional)">
                <Input type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
              </Field>
            </div>
            <Field label="Title">
              <Input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} maxLength={160} />
            </Field>
            <Field label="Issuer or organization">
              <Input value={draft.organization} onChange={(e) => setDraft({ ...draft, organization: e.target.value })} maxLength={160} />
            </Field>
            <Field label="Short description">
              <Textarea rows={2} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} maxLength={600} />
            </Field>
            <Field label="Evidence link (optional)">
              <Input value={draft.link} onChange={(e) => setDraft({ ...draft, link: e.target.value })} placeholder="https://" />
            </Field>
            <Field label="Skills this shows (optional)" hint="A skill listed here counts as supporting evidence for it.">
              <TagInput value={draft.skills} onChange={(skills) => setDraft({ ...draft, skills })} />
            </Field>
            <div className="flex gap-2">
              <Button disabled={draft.title.trim().length < 2 || save.isPending} onClick={() => saveDraft().catch(() => undefined)}>
                Save achievement
              </Button>
              <Button variant="outline" onClick={() => setDraft(null)}>
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Button variant="outline" onClick={() => setDraft({ ...EMPTY })}>
          Add an achievement
        </Button>
      )}

      <ReadingResume loading={sugg.isLoading && Boolean(profile.resume)} pending={sugg.data?.pending} />

      {unused.length > 0 && (
        <section aria-label="Resume suggestions" className="space-y-2">
          <h2 className="text-lg font-semibold">Suggested from your resume</h2>
          <p className="text-xs text-claim">{sugg.data?.source === "ai" ? "Read from your PDF with AI and checked against your resume text." : "Read from your PDF with simple rules (no AI model)."} These are suggestions: review and correct them before adding.</p>
          {unused.map((s) => (
            <div key={s.title} className="flex items-start justify-between gap-3 rounded-lg border border-dashed border-line bg-white/60 p-3 text-sm">
              <div>
                <p className="font-medium">{s.title}</p>
                {s.description && <p className="text-claim">{s.description}</p>}
              </div>
              <Button variant="outline" onClick={() => setDraft({ ...EMPTY, kind: s.kind, title: s.title, description: s.description, skills: s.skills })}>
                Review and add
              </Button>
            </div>
          ))}
        </section>
      )}
    </StepFrame>
  );
}
