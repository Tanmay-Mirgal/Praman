"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { API_URL, api, uploadPdf, type Me, type SkillView } from "@/lib/api";
import { SealMark } from "@/components/shared/SealMark";
import { TARGET_ROLES } from "@/features/profile/hooks";
import { useToast } from "@/components/providers";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Loader, Loading } from "@/components/shared/Loader";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Field, ReadingResume, StepFrame, useProfile, useResumeSuggestions, type StepProps } from "@/components/wizard";
import { ProjectsStep } from "@/components/ProjectsStep";
import { AchievementsStep } from "@/components/AchievementsStep";

const ROLES = TARGET_ROLES;
const CATEGORIES: Array<[SkillView["category"], string]> = [
  ["language", "Languages"],
  ["framework", "Frameworks"],
  ["database", "Databases"],
  ["tool", "Tools"],
  ["concept", "Concepts"],
];

export default function OnboardingPage() {
  const router = useRouter();
  const me = useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/auth/me") });
  const profile = useProfile();
  const [step, setStep] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (me.isError) router.replace("/login");
    if (me.data && me.data.user.role !== "student") router.replace("/officer");
  }, [me.isError, me.data, router]);

  // Resume where the student left off, unless they came here to edit one section.
  useEffect(() => {
    if (step !== null || !profile.data) return;
    const q = new URLSearchParams(window.location.search);
    const wanted = Number(q.get("step"));
    if (wanted >= 1 && wanted <= 7) {
      setStep(wanted);
      setEditing(q.get("edit") === "1");
    } else if (profile.data.onboarding.done) router.replace("/dashboard");
    else setStep(profile.data.onboarding.step);
  }, [profile.data, step, router]);

  const go = useCallback((n: number, edit = editing) => {
    setStep(n);
    setEditing(edit);
    window.history.replaceState(null, "", `/onboarding?step=${n}${edit ? "&edit=1" : ""}`);
    window.scrollTo({ top: 0 });
  }, [editing]);

  if (!profile.data || step === null) {
    return (
      <div className="p-6">
        <Loading />
      </div>
    );
  }
  const p = profile.data;
  const props: StepProps = {
    profile: p,
    editing,
    back: step > 1 ? () => go(editing ? 6 : step - 1) : null,
    next: () => (editing ? go(6, false) : go(step + 1)),
  };
  // Editing a single section from the dashboard or review returns to review (step 6).
  const editFrom = (n: number) => go(n, true);

  return (
    <div className="min-h-screen px-4 py-6 md:py-10">
      <div className="mx-auto mb-6 flex max-w-2xl items-center justify-between">
        <span className="flex items-center gap-2">
          <SealMark className="h-7 w-7 text-ink" />
          <span className="font-display text-xl font-semibold">Praman</span>
        </span>
        {p.onboarding.done && (
          <Button variant="ghost" onClick={() => router.push("/dashboard")}>
            Back to dashboard
          </Button>
        )}
      </div>
      {step === 1 && <StepAbout {...props} />}
      {step === 2 && <StepResume {...props} />}
      {step === 3 && <StepSkills {...props} />}
      {step === 4 && <ProjectsStep {...props} />}
      {step === 5 && <AchievementsStep {...props} />}
      {step === 6 && <StepReview {...props} onEdit={editFrom} onContinue={() => (p.onboarding.done ? router.push("/dashboard") : go(7))} onBackTo={() => go(5, false)} />}
      {step === 7 && <StepRoadmap {...props} onBackTo={() => go(6, false)} />}
    </div>
  );
}

// ------------------------------------------------------------------ step 1

function StepAbout({ profile, next, back, editing }: StepProps) {
  const qc = useQueryClient();
  const u = profile.user;
  const year = new Date().getFullYear();
  const [name, setName] = useState(u.name);
  const [email, setEmail] = useState(u.collegeEmail ?? u.email ?? "");
  const [branch, setBranch] = useState(u.branch ?? "");
  const [gradYear, setGradYear] = useState(String(u.gradYear ?? year + 1));
  const initialCustom = Boolean(u.targetRole && !ROLES.includes(u.targetRole));
  const [roleChoice, setRoleChoice] = useState(u.targetRole ? (initialCustom ? "custom" : u.targetRole) : "");
  const [custom, setCustom] = useState(initialCustom ? (u.targetRole ?? "") : "");
  const [cgpa, setCgpa] = useState(u.academics.entered.cgpa?.toString() ?? "");
  const [backlogs, setBacklogs] = useState(u.academics.entered.backlogs?.toString() ?? "");
  const role = roleChoice === "custom" ? custom.trim() : roleChoice;
  const valid = name.trim().length >= 2 && /\S+@\S+\.\S+/.test(email) && branch.trim().length >= 2 && role.length >= 2;

  const save = useMutation({
    mutationFn: () =>
      api("/me/profile/basics", {
        method: "PUT",
        body: { name, collegeEmail: email, branch, gradYear: Number(gradYear), targetRole: role, cgpa: cgpa === "" ? null : Number(cgpa), backlogs: backlogs === "" ? null : Number(backlogs) },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["profile"] }),
  });

  return (
    <StepFrame
      step={1}
      total={7}
      title="About you and your target role"
      hint="We prefilled what we know from your sign-in. Check it and fix anything that is off."
      onBack={back}
      busy={save.isPending}
      canContinue={valid}
      onContinue={async () => {
        await save.mutateAsync();
        next();
      }}
      continueLabel={editing ? "Save and return to review" : "Continue"}
    >
      <Field label="Full name">
        <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
      </Field>
      <Field label="College email" hint={u.email ? "Prefilled from your sign-in email." : undefined}>
        <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Branch">
          <Input list="branches" value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="e.g. CSE" />
          <datalist id="branches">
            {["CSE", "IT", "ECE", "EEE", "MECH", "CIVIL", "AI & DS"].map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </Field>
        <Field label="Graduation year">
          <Select className="w-full" value={gradYear} onChange={(e) => setGradYear(e.target.value)}>
            {Array.from({ length: 7 }, (_, i) => year - 1 + i).map((y) => (
              <option key={y}>{y}</option>
            ))}
          </Select>
        </Field>
      </div>

      <fieldset>
        <legend className="mb-1 text-sm font-medium">Target role</legend>
        <div className="flex flex-wrap gap-2">
          {[...ROLES, "custom"].map((r) => (
            <Button
              key={r}
              type="button"
              size="sm"
              variant={roleChoice === r ? "default" : "outline"}
              aria-pressed={roleChoice === r}
              onClick={() => setRoleChoice(r)}
              className="rounded-full"
            >
              {r === "custom" ? "Something else" : r}
            </Button>
          ))}
        </div>
        {roleChoice === "custom" && <Input className="mt-2" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Type your target role" aria-label="Custom target role" />}
      </fieldset>

      <div className="rounded-lg border border-line bg-white p-3">
        <p className="text-sm font-medium">Academic details (optional)</p>
        <p className="mt-0.5 text-xs text-claim">
          What you type here is <b>student-entered</b>. Drive eligibility only uses the record your Placement Officer confirms.
        </p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <Field label="CGPA">
            <Input type="number" step="0.01" min={0} max={10} value={cgpa} onChange={(e) => setCgpa(e.target.value)} />
          </Field>
          <Field label="Active backlogs">
            <Input type="number" min={0} value={backlogs} onChange={(e) => setBacklogs(e.target.value)} />
          </Field>
        </div>
        <p className="mt-2 text-xs">
          {u.academics.confirmed ? (
            <Badge variant="verified">
              Officer-confirmed: CGPA {u.academics.confirmed.cgpa}, backlogs {u.academics.confirmed.backlogs}
            </Badge>
          ) : (
            <Badge variant="attention">Not yet confirmed by your Placement Officer</Badge>
          )}
        </p>
      </div>
    </StepFrame>
  );
}

// ------------------------------------------------------------------ step 2

function StepResume({ profile, next, back, editing }: StepProps) {
  const qc = useQueryClient();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [version, setVersion] = useState(0);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["profile"] });
    qc.invalidateQueries({ queryKey: ["resume-suggestions"] });
    setVersion((v) => v + 1);
  };
  const upload = useMutation({
    mutationFn: (f: File) => uploadPdf<{ resume: { extraction: string } }>("/me/resume", f),
    onSuccess: (r) => {
      refresh();
      toast(r.resume.extraction === "ok" ? "Resume uploaded. Suggestions are ready in the next steps." : "Resume saved. We could not read its text, so enter your details by hand.", r.resume.extraction === "ok" ? "success" : "error");
    },
  });
  const remove = useMutation({ mutationFn: () => api("/me/resume", { method: "DELETE" }), onSuccess: refresh });
  const mark = useMutation({ mutationFn: () => api("/me/onboarding/step", { body: { step: 2 } }), onSuccess: () => qc.invalidateQueries({ queryKey: ["profile"] }) });
  const r = profile.resume;

  const pick = (f: File | undefined) => {
    if (!f) return;
    if (f.type !== "application/pdf" && !f.name.toLowerCase().endsWith(".pdf")) return toast("Please choose a PDF file");
    if (f.size > 5 * 1024 * 1024) return toast("The PDF must be under 5 MB");
    upload.mutate(f);
  };

  return (
    <StepFrame
      step={2}
      total={7}
      title="Your resume"
      hint="Upload your own resume as a PDF. Only you and your college's Placement Officers can open it. We use its text to suggest entries for the next steps, and you correct every one."
      onBack={back}
      busy={mark.isPending}
      onContinue={async () => {
        await mark.mutateAsync();
        next();
      }}
      continueLabel={editing ? "Save and return to review" : r ? "Continue" : "Skip and enter details myself"}
    >
      <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="sr-only" aria-label="Choose a PDF resume" onChange={(e) => pick(e.target.files?.[0])} />
      <ReadingResume loading={upload.isPending} />
      {!r ? (
        <div className="rounded-xl border-2 border-dashed border-line bg-white p-8 text-center">
          <p className="text-sm text-claim">PDF only, up to 5 MB.</p>
          <Button className="mt-3" disabled={upload.isPending} onClick={() => fileRef.current?.click()}>
            {upload.isPending ? "Uploading..." : "Choose a PDF"}
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-white p-3 text-sm">
            <div>
              <p className="font-medium">{r.filename}</p>
              <p className="text-claim">{(r.size / 1024).toFixed(0)} KB</p>
              {r.extraction !== "ok" && <p className="mt-1 text-lapse">We could not read text from this PDF. It is saved, and you can enter your skills, projects and achievements by hand.</p>}
            </div>
            <div className="flex gap-1">
              <Button variant="outline" disabled={upload.isPending} onClick={() => fileRef.current?.click()}>
                {upload.isPending ? "Replacing..." : "Replace"}
              </Button>
              <Button variant="ghost" disabled={remove.isPending} onClick={() => remove.mutate()}>
                Remove
              </Button>
            </div>
          </div>
          <iframe key={version} title="Resume preview" src={`${API_URL}/me/resume/file#view=FitH`} className="h-[28rem] w-full rounded-lg border border-line bg-white" />
        </div>
      )}
    </StepFrame>
  );
}

// ------------------------------------------------------------------ step 3

interface Chip {
  name: string;
  category: SkillView["category"];
  suggested?: boolean;
}

function StepSkills({ profile, next, back, editing }: StepProps) {
  const qc = useQueryClient();
  const sugg = useResumeSuggestions<{ pending?: boolean; skills: Array<{ name: string; category: SkillView["category"] }> }>();
  const [chips, setChips] = useState<Chip[] | null>(null);
  const [draft, setDraft] = useState("");
  const [cat, setCat] = useState<SkillView["category"]>("language");
  const [renaming, setRenaming] = useState<number | null>(null);
  const [rename, setRename] = useState("");

  // Saved skills plus unsaved resume suggestions (marked), all editable before Continue.
  useEffect(() => {
    if (chips !== null || !sugg.data) return;
    const saved: Chip[] = profile.skills.map((s) => ({ name: s.name, category: s.category }));
    const extra: Chip[] = (sugg.data.skills ?? []).filter((s) => !saved.some((x) => x.name.toLowerCase() === s.name.toLowerCase())).map((s) => ({ ...s, suggested: true }));
    setChips([...saved, ...extra]);
  }, [sugg.data, chips, profile.skills]);

  const save = useMutation({
    mutationFn: () => api("/me/profile/skills", { method: "PUT", body: { skills: (chips ?? []).map(({ name, category }) => ({ name, category })) } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["profile"] }),
  });

  if (chips === null) return <Loading />;
  const add = () => {
    const name = draft.trim();
    if (name && !chips.some((c) => c.name.toLowerCase() === name.toLowerCase())) setChips([...chips, { name, category: cat }]);
    setDraft("");
  };
  const hasSuggestions = chips.some((c) => c.suggested);

  return (
    <StepFrame
      step={3}
      total={7}
      title="Your technical skills"
      hint="Skills you add here start as Unverified. They become In Progress when a project, achievement or assessment supports them."
      onBack={back}
      busy={save.isPending}
      onContinue={async () => {
        await save.mutateAsync();
        next();
      }}
      continueLabel={editing ? "Save and return to review" : "Continue"}
    >
      <ReadingResume loading={sugg.isLoading && Boolean(profile.resume)} pending={sugg.data?.pending} />
      {hasSuggestions && <p className="rounded-lg bg-evid-soft p-2 text-sm text-evid">Dashed chips are suggestions read from your resume. Remove, rename or keep them. Nothing is saved until you continue.</p>}
      {CATEGORIES.map(([key, label]) => {
        const group = chips.map((c, i) => ({ c, i })).filter(({ c }) => c.category === key);
        return (
          <div key={key}>
            <h2 className="text-sm font-semibold">{label}</h2>
            <div className="mt-1 flex min-h-8 flex-wrap gap-2">
              {group.length === 0 && <span className="text-xs text-claim">None yet</span>}
              {group.map(({ c, i }) =>
                renaming === i ? (
                  <form
                    key={i}
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (rename.trim()) setChips(chips.map((x, k) => (k === i ? { ...x, name: rename.trim() } : x)));
                      setRenaming(null);
                    }}
                  >
                    <Input autoFocus value={rename} onChange={(e) => setRename(e.target.value)} onBlur={() => setRenaming(null)} className="h-8 w-36 py-0" aria-label="Rename skill" />
                  </form>
                ) : (
                  <span key={i} className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-sm ${c.suggested ? "border-dashed border-evid bg-evid-soft" : "border-line bg-white"}`}>
                    <button
                      type="button"
                      className="hover:underline"
                      title="Rename"
                      onClick={() => {
                        setRenaming(i);
                        setRename(c.name);
                      }}
                    >
                      {c.name}
                    </button>
                    <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${c.name}`} className="size-5 rounded-full" onClick={() => setChips(chips.filter((_, k) => k !== i))}>
                      ×
                    </Button>
                  </span>
                ),
              )}
            </div>
          </div>
        );
      })}
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <Input className="min-w-40 flex-1" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add a skill, e.g. PostgreSQL" aria-label="Skill name" />
        <Select value={cat} onChange={(e) => setCat(e.target.value as SkillView["category"])} aria-label="Category">
          {CATEGORIES.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </Select>
        <Button type="submit" variant="outline" disabled={!draft.trim()}>
          Add
        </Button>
      </form>
    </StepFrame>
  );
}

// ------------------------------------------------------------------ step 6

function Section({ title, onEdit, children }: { title: string; onEdit: () => void; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-line bg-white p-4">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-lg font-semibold">{title}</h2>
        <Button variant="outline" onClick={onEdit} aria-label={`Edit ${title}`}>
          Edit
        </Button>
      </div>
      <div className="text-sm">{children}</div>
    </section>
  );
}

function StepReview({ profile, back, onEdit, onContinue }: StepProps & { onEdit: (n: number) => void; onContinue: () => void; onBackTo: () => void }) {
  const qc = useQueryClient();
  const u = profile.user;
  const mark = useMutation({ mutationFn: () => api("/me/onboarding/step", { body: { step: 6 } }), onSuccess: () => qc.invalidateQueries({ queryKey: ["profile"] }) });
  return (
    <StepFrame
      step={6}
      total={7}
      title="Review your profile"
      hint="This is exactly what your roadmap and your drive matches will use. Edit anything that is wrong."
      onBack={back}
      busy={mark.isPending}
      onContinue={async () => {
        await mark.mutateAsync();
        onContinue();
      }}
      continueLabel={profile.onboarding.done ? "Looks good, back to dashboard" : "Looks good, build my roadmap"}
    >
      <Section title="About you" onEdit={() => onEdit(1)}>
        <p>
          <b>{u.name}</b> · {u.collegeEmail ?? u.email}
        </p>
        <p className="text-claim">
          {u.branch}, class of {u.gradYear} · Target role: <b className="text-ink">{u.targetRole}</b>
        </p>
        <p className="mt-1 text-claim">
          Academics entered by you: CGPA {u.academics.entered.cgpa ?? "not given"}, backlogs {u.academics.entered.backlogs ?? "not given"}.{" "}
          {u.academics.confirmed ? `Officer-confirmed: CGPA ${u.academics.confirmed.cgpa}, backlogs ${u.academics.confirmed.backlogs}.` : "Not yet confirmed by an officer."}
        </p>
      </Section>
      <Section title="Resume" onEdit={() => onEdit(2)}>
        {profile.resume ? (
          <p>
            {profile.resume.filename}{" "}
            <a className="underline" href={`${API_URL}/me/resume/file`} target="_blank" rel="noreferrer">
              Open
            </a>
          </p>
        ) : (
          <p className="text-claim">No resume uploaded.</p>
        )}
      </Section>
      <Section title="Technical skills" onEdit={() => onEdit(3)}>
        {profile.skills.length === 0 ? (
          <p className="text-claim">No skills added.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {profile.skills.map((s) => (
              <li key={s.name} className="flex items-center gap-1 rounded-full border border-line px-2.5 py-1">
                {s.name} <StatusBadge status={s.status} />
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Projects and repositories" onEdit={() => onEdit(4)}>
        {profile.projects.length === 0 ? (
          <p className="text-claim">No projects added.</p>
        ) : (
          <ul className="space-y-2">
            {profile.projects.map((p) => (
              <li key={p.id}>
                <b>{p.title}</b> {p.repo && <Badge>GitHub: {p.repo.fullName}</Badge>}
                <p className="text-claim">{p.contribution || p.description || "No description"}</p>
                {p.skills.length > 0 && <p className="text-xs text-claim">Skills: {p.skills.join(", ")}</p>}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Achievements" onEdit={() => onEdit(5)}>
        {profile.achievements.length === 0 ? (
          <p className="text-claim">No achievements added.</p>
        ) : (
          <ul className="space-y-1">
            {profile.achievements.map((a) => (
              <li key={a.id}>
                <b>{a.title}</b> <Badge>{a.kind}</Badge> <span className="text-claim">{[a.organization, a.date].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </StepFrame>
  );
}

// ------------------------------------------------------------------ step 7

function StepRoadmap({ back, onBackTo }: StepProps & { onBackTo: () => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const started = useRef(false);
  const gen = useMutation({
    mutationFn: () => api("/me/roadmap/generate", { body: {} }),
    onSuccess: async () => {
      await qc.invalidateQueries();
      router.replace("/dashboard");
    },
  });
  const finish = useMutation({
    mutationFn: () => api("/me/onboarding/finish", { body: {} }),
    onSuccess: async () => {
      await qc.invalidateQueries();
      router.replace("/dashboard");
    },
  });
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    gen.mutate();
  }, [gen]);

  return (
    <StepFrame
      step={7}
      total={7}
      title="Generate your personal roadmap"
      hint="We read your saved profile and target role and write a plan built around your own work."
      onBack={back ? onBackTo : null}
      busy={gen.isPending}
      continueLabel={gen.isError ? "Try again" : "Working..."}
      canContinue={gen.isError}
      onContinue={() => gen.mutate()}
      secondary={
        gen.isError ? (
          <Button variant="outline" disabled={finish.isPending} onClick={() => finish.mutate()}>
            Go to dashboard without a roadmap
          </Button>
        ) : undefined
      }
    >
      {gen.isPending && <Loader title="Building your roadmap..." sub="Matching your skills, projects and achievements to your target role. This can take up to a minute." />}
      {gen.isError && (
        <div role="alert" className="rounded-xl border border-alarm/30 bg-alarm-soft p-4 text-sm">
          <p className="font-medium text-alarm">The roadmap could not be generated.</p>
          <p className="mt-1">{gen.error instanceof Error ? gen.error.message : "Something went wrong."}</p>
          <p className="mt-2 text-claim">Your profile is saved. Nothing was lost, and you do not need to start again.</p>
        </div>
      )}
    </StepFrame>
  );
}
