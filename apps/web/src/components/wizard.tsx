"use client";
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type ProfileView } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader } from "@/components/shared/Loader";

export { useProfile } from "@/features/profile/hooks";

/** Resume suggestions. The API answers instantly and keeps improving them with AI in the background; poll until done. */
export function useResumeSuggestions<T extends { pending?: boolean }>() {
  return useQuery({
    queryKey: ["resume-suggestions"],
    queryFn: () => api<T>("/me/resume/suggestions"),
    refetchInterval: (q) => (q.state.data?.pending ? 2500 : false),
  });
}

/** Shown while the resume is being read. Uses the app's one loader. */
export function ReadingResume({ loading, pending }: { loading: boolean; pending?: boolean }) {
  if (!loading && !pending) return null;
  return <Loader compact title={loading ? "Reading your resume..." : "Improving these with AI..."} sub={loading ? "This takes a few seconds." : "Use the quick results now. Better ones replace them when ready."} />;
}

export interface StepProps {
  profile: ProfileView;
  /** Called when the step is saved and the student should move on (or back to review when editing). */
  next: () => void;
  back: (() => void) | null;
  editing: boolean;
}

/** One step per screen: progress, a descriptive heading, the step body, then Back and Continue. */
export function StepFrame({
  step,
  total,
  title,
  hint,
  children,
  onBack,
  onContinue,
  continueLabel = "Continue",
  busy,
  canContinue = true,
  secondary,
}: {
  step: number;
  total: number;
  title: string;
  hint?: string;
  children: ReactNode;
  onBack: (() => void) | null;
  onContinue: () => void;
  continueLabel?: string;
  busy?: boolean;
  canContinue?: boolean;
  secondary?: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-2xl">
      <p className="text-sm font-medium text-claim" aria-live="polite">
        Step {step} of {total}
      </p>
      <div className="mt-2 flex gap-1" role="progressbar" aria-valuemin={1} aria-valuemax={total} aria-valuenow={step} aria-label={`Step ${step} of ${total}`}>
        {Array.from({ length: total }, (_, i) => (
          <div key={i} className={`h-1.5 flex-1 rounded-full ${i + 1 < step ? "bg-seal" : i + 1 === step ? "bg-ink" : "bg-line"}`} />
        ))}
      </div>
      <h1 className="mt-5 text-3xl font-semibold leading-tight">{title}</h1>
      {hint && <p className="mt-1 text-sm text-claim">{hint}</p>}
      <div className="mt-5 space-y-4">{children}</div>
      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        {onBack ? (
          <Button variant="outline" onClick={onBack} disabled={busy}>
            Back
          </Button>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-2">
          {secondary}
          <Button onClick={onContinue} disabled={busy || !canContinue}>
            {busy ? "Saving..." : continueLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

export const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <label className="block text-sm">
    <span className="mb-1 block font-medium">{label}</span>
    {children}
    {hint && <span className="mt-1 block text-xs text-claim">{hint}</span>}
  </label>
);

/** Comma/Enter separated tag entry used for project and achievement skills. */
export function TagInput({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const parts = draft.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length) onChange([...new Set([...value, ...parts])]);
    setDraft("");
  };
  return (
    <div>
      <div className="mb-1 flex flex-wrap gap-1">
        {value.map((t) => (
          <Badge key={t} variant="progress" className="gap-1">
            {t}
            <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${t}`} className="ml-0.5 size-4 rounded-full text-progress-fg" onClick={() => onChange(value.filter((x) => x !== t))}>
              ×
            </Button>
          </Badge>
        ))}
      </div>
      <Input
        value={draft}
        placeholder={placeholder ?? "Type a skill and press Enter"}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            add();
          }
        }}
        onBlur={add}
      />
    </div>
  );
}

export const fmtDate = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "-";
export const fmtDay = (d: string | Date | null | undefined) => (d ? new Date(d).toLocaleDateString(undefined, { dateStyle: "medium" }) : "-");
