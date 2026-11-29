"use client";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { API_URL, api, type ProfileView, type ProjectView } from "@/lib/api";
import { useToast } from "@/components/providers";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Field, ReadingResume, StepFrame, TagInput, useResumeSuggestions, type StepProps } from "@/components/wizard";

interface Suggestions {
  available: boolean;
  source?: "ai" | "rules";
  pending?: boolean;
  projects: Array<{ title: string; description: string; skills: string[] }>;
}
interface GhStatus {
  configured: boolean;
  connected: boolean;
  login: string | null;
  consent: boolean;
}
interface Repo {
  id: number;
  name: string;
  fullName: string;
  description: string | null;
  language: string | null;
}
interface Draft {
  id?: string;
  title: string;
  description: string;
  contribution: string;
  skills: string[];
  link: string;
}
const EMPTY: Draft = { title: "", description: "", contribution: "", skills: [], link: "" };

const toInput = (p: ProjectView) => ({ id: p.id, title: p.title, description: p.description, contribution: p.contribution, skills: p.skills, link: p.link });
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const similar = (a: string, b: string) => {
  const x = norm(a);
  const y = norm(b);
  return x.length > 2 && y.length > 2 && (x.includes(y) || y.includes(x));
};

export function ProjectsStep({ profile, next, back, editing }: StepProps) {
  const qc = useQueryClient();
  const toast = useToast();
  const [draft, setDraft] = useState<Draft | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["profile"] });

  const save = useMutation({
    mutationFn: (projects: Array<ReturnType<typeof toInput>>) => api<ProfileView>("/me/profile/projects", { method: "PUT", body: { projects } }),
    onSuccess: () => refresh(),
  });
  const sugg = useResumeSuggestions<Suggestions>();

  const list = profile.projects.map(toInput);
  const saveDraft = async () => {
    if (!draft) return;
    const item = { ...draft };
    const projects = item.id ? list.map((p) => (p.id === item.id ? { ...p, ...item } : p)) : [...list, item];
    await save.mutateAsync(projects as typeof list);
    setDraft(null);
  };
  const remove = (id: string) => save.mutate(list.filter((p) => p.id !== id));

  const addSuggestion = (s: { title: string; description: string; skills: string[] }) => setDraft({ ...EMPTY, title: s.title, description: s.description, skills: s.skills });
  const unusedSuggestions = (sugg.data?.projects ?? []).filter((s) => !profile.projects.some((p) => norm(p.title) === norm(s.title)));

  return (
    <StepFrame
      step={4}
      total={7}
      title="Your projects and GitHub repositories"
      hint="Add projects by hand, connect GitHub to pick repositories, or both. Nothing is imported unless you choose it."
      onBack={back}
      busy={save.isPending}
      onContinue={async () => {
        await save.mutateAsync(list);
        next();
      }}
      continueLabel={editing ? "Save and return to review" : "Continue"}
    >
      <section aria-label="Your projects" className="space-y-2">
        <h2 className="text-lg font-semibold">Your projects ({profile.projects.length})</h2>
        {profile.projects.length === 0 && <EmptyState compact title="No projects yet. Add your first project below." />}
        {profile.projects.map((p) => (
          <ProjectCard key={p.id} p={p} onEdit={() => setDraft({ id: p.id, title: p.title, description: p.description, contribution: p.contribution, skills: p.skills, link: p.link })} onRemove={() => remove(p.id)} onAddSkill={(s) => save.mutate(list.map((x) => (x.id === p.id ? { ...x, skills: [...new Set([...x.skills, s])] } : x)))} onRepoRemoved={refresh} />
        ))}
      </section>

      {draft ? (
        <Card>
          <CardContent className="space-y-3">
            <h2 className="text-lg font-semibold">{draft.id ? "Edit project" : "Add a project"}</h2>
            <Field label="Title">
              <Input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} maxLength={120} />
            </Field>
            <Field label="Short description">
              <Textarea rows={2} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} maxLength={600} />
            </Field>
            <Field label="Your personal contribution" hint="What did you build or decide yourself?">
              <Textarea rows={2} value={draft.contribution} onChange={(e) => setDraft({ ...draft, contribution: e.target.value })} maxLength={600} />
            </Field>
            <Field label="Skills used" hint="Listing a skill here moves it from Unverified to In Progress.">
              <TagInput value={draft.skills} onChange={(skills) => setDraft({ ...draft, skills })} />
            </Field>
            <Field label="Project or demo link (optional)" hint="A GitHub repository link is checked against your connected account: it must be yours and not a fork.">
              <Input value={draft.link} onChange={(e) => setDraft({ ...draft, link: e.target.value })} placeholder="https://" />
            </Field>
            <div className="flex gap-2">
              <Button disabled={draft.title.trim().length < 2 || save.isPending} onClick={() => saveDraft().catch(() => undefined)}>
                {save.isPending ? "Saving..." : "Save project"}
              </Button>
              <Button variant="outline" onClick={() => setDraft(null)}>
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Button variant="outline" onClick={() => setDraft({ ...EMPTY })}>
          {profile.projects.length ? "Add another project" : "Add your first project"}
        </Button>
      )}

      <ReadingResume loading={sugg.isLoading && Boolean(profile.resume)} pending={sugg.data?.pending} />

      {unusedSuggestions.length > 0 && (
        <section aria-label="Resume suggestions" className="space-y-2">
          <h2 className="text-lg font-semibold">Suggested from your resume</h2>
          <p className="text-xs text-claim">{sugg.data?.source === "ai" ? "Read from your PDF with AI and checked against your resume text." : "Read from your PDF with simple rules (no AI model)."} These are suggestions: review and correct them before adding.</p>
          {unusedSuggestions.map((s) => (
            <div key={s.title} className="flex items-start justify-between gap-3 rounded-lg border border-dashed border-line bg-white/60 p-3 text-sm">
              <div>
                <p className="font-medium">{s.title}</p>
                {s.description && <p className="text-claim">{s.description}</p>}
              </div>
              <Button variant="outline" onClick={() => addSuggestion(s)}>
                Review and add
              </Button>
            </div>
          ))}
        </section>
      )}

      <GithubPicker profile={profile} toast={toast} onChanged={refresh} />
    </StepFrame>
  );
}

function ProjectCard({ p, onEdit, onRemove, onAddSkill, onRepoRemoved }: { p: ProjectView; onEdit: () => void; onRemove: () => void; onAddSkill: (s: string) => void; onRepoRemoved: () => void }) {
  const dropRepo = useMutation({ mutationFn: () => api(`/github/projects/${p.id}/repo`, { method: "DELETE" }), onSuccess: onRepoRemoved });
  const suggested = (p.repo?.detectedSkills ?? []).filter((s) => !p.skills.some((x) => x.toLowerCase() === s.toLowerCase()));
  return (
    <div className="rounded-lg border border-line bg-white p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">
            {p.title} {p.repo && <Badge variant="unverified">GitHub: {p.repo.fullName}</Badge>}
          </p>
          {p.contribution ? <p className="text-claim">{p.contribution}</p> : p.description ? <p className="text-claim">{p.description}</p> : <p className="text-lapse">Add what you personally did on this project.</p>}
          <div className="mt-1 flex flex-wrap gap-1">
            {p.skills.map((s) => (
              <Badge key={s} variant="progress">
                {s}
              </Badge>
            ))}
          </div>
        </div>
        <div className="flex gap-1">
          <Button variant="ghost" onClick={onEdit}>
            Edit
          </Button>
          {p.repo ? (
            <Button variant="ghost" onClick={() => dropRepo.mutate()} disabled={dropRepo.isPending}>
              {p.origin === "github" ? "Remove repository" : "Detach repository"}
            </Button>
          ) : (
            <Button variant="ghost" onClick={onRemove}>
              Remove
            </Button>
          )}
          {p.repo && p.origin !== "github" && (
            <Button variant="ghost" onClick={onRemove}>
              Remove
            </Button>
          )}
        </div>
      </div>
      {suggested.length > 0 && (
        <p className="mt-2 text-xs text-claim">
          Detected in the repository, not yet counted as evidence:{" "}
          {suggested.map((s) => (
            <Button key={s} variant="outline" size="sm" className="mr-1 h-6 rounded-full px-2 text-xs" onClick={() => onAddSkill(s)} aria-label={`Add ${s} to this project`}>
              + {s}
            </Button>
          ))}
        </p>
      )}
    </div>
  );
}

function GithubPicker({ profile, toast, onChanged }: { profile: ProfileView; toast: (m: string, k?: "error" | "success") => void; onChanged: () => void }) {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ["gh-status"], queryFn: () => api<GhStatus>("/github/status") });
  const [repos, setRepos] = useState<Repo[]>([]);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState<Record<string, string>>({}); // fullName -> "new" | projectId
  const [q, setQ] = useState("");

  const ready = status.data?.connected && status.data.consent;
  const load = async (p: number) => {
    setLoading(true);
    setError(null);
    try {
      const r = await api<{ repos: Repo[]; hasMore: boolean }>(`/github/repos?page=${p}`);
      setRepos((x) => (p === 1 ? r.repos : [...x, ...r.repos]));
      setPage(p);
      setMore(r.hasMore);
    } catch (e) {
      setError(e instanceof Error ? e.message : "GitHub could not be reached");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    if (ready && page === 0) void load(1);
  }, [ready]);

  const grant = useMutation({ mutationFn: () => api("/consent/grant", { body: {} }), onSuccess: () => qc.invalidateQueries({ queryKey: ["gh-status"] }) });
  const importSel = useMutation({
    mutationFn: async () => {
      for (const [fullName, target] of Object.entries(picked)) {
        await api("/github/select", { body: { repos: [fullName], ...(target !== "new" ? { attachToProjectId: target } : {}) } });
      }
    },
    onSuccess: () => {
      toast(`${Object.keys(picked).length} repositor${Object.keys(picked).length === 1 ? "y" : "ies"} added`, "success");
      setPicked({});
      onChanged();
    },
    onError: () => onChanged(),
  });

  const taken = new Set(profile.projects.map((p) => p.repo?.fullName.toLowerCase()).filter(Boolean));
  const candidates = profile.projects.filter((p) => !p.repo);
  const visible = repos.filter((r) => !taken.has(r.fullName.toLowerCase()) && `${r.name} ${r.description ?? ""} ${r.language ?? ""}`.toLowerCase().includes(q.toLowerCase()));

  const toggle = (r: Repo) =>
    setPicked((p) => {
      const n = { ...p };
      if (n[r.fullName]) delete n[r.fullName];
      else n[r.fullName] = candidates.find((c) => similar(c.title, r.name))?.id ?? "new";
      return n;
    });

  return (
    <section aria-label="GitHub repositories" className="space-y-3 rounded-xl border border-line bg-white p-4">
      <h2 className="text-lg font-semibold">GitHub repositories (optional)</h2>
      {status.isLoading && <p className="text-sm text-claim">Checking GitHub connection...</p>}
      {typeof window !== "undefined" && new URLSearchParams(window.location.search).get("github") === "error" && !status.data?.connected && (
        <p className="rounded-lg bg-lapse-soft p-2 text-sm text-lapse">GitHub sign-in did not complete. Try Connect GitHub again, or add your projects manually and keep going.</p>
      )}
      {typeof window !== "undefined" && new URLSearchParams(window.location.search).get("github") === "taken" && !status.data?.connected && (
        <p className="rounded-lg bg-lapse-soft p-2 text-sm text-lapse">
          That GitHub account is already linked to a different Praman account, so it could not be connected here. Sign in to that account instead, or use a different GitHub account. You can also add projects manually and keep going.
        </p>
      )}
      {status.data && !status.data.configured && !status.data.connected && (
        <p className="text-sm text-claim">GitHub sign-in is not set up on this server, so repositories cannot be listed. Add your projects manually above. You can still finish onboarding.</p>
      )}
      {status.data && status.data.configured && !status.data.connected && (
        <div className="space-y-2 text-sm">
          <p className="text-claim">Connect GitHub to choose which of your own repositories to show. Praman lists only names, descriptions and languages. Nothing is selected for you.</p>
          <Button asChild variant="outline">
            <a href={`${API_URL}/auth/github?connect=1`}>Connect GitHub</a>
          </Button>
        </div>
      )}
      {status.data?.connected && !status.data.consent && (
        <div className="space-y-2 text-sm">
          <p>
            Connected as <b>{status.data.login}</b>. Your repositories are only read after you select them.
          </p>
          <Button variant="outline" disabled={grant.isPending} onClick={() => grant.mutate()}>
            I allow Praman to read the repositories I select
          </Button>
        </div>
      )}
      {ready && (
        <div className="space-y-2">
          <p className="text-sm text-claim">
            Showing repositories owned by <b>{status.data?.login}</b>. Forks are not listed. Tick the ones you want to include.
          </p>
          <Input aria-label="Search repositories" placeholder="Search by name, description or language" value={q} onChange={(e) => setQ(e.target.value)} />
          {error && (
            <p className="rounded-lg bg-lapse-soft p-2 text-sm text-lapse">
              {error} You can keep going without GitHub.{" "}
              <Button variant="link" size="sm" className="h-auto" onClick={() => load(Math.max(1, page))}>
                Try again
              </Button>
            </p>
          )}
          <ul className="max-h-80 divide-y divide-line overflow-y-auto rounded-lg border border-line">
            {visible.map((r) => (
              <li key={r.id} className="p-2.5 text-sm">
                <label className="flex cursor-pointer items-start gap-2">
                  <input type="checkbox" className="mt-1" checked={Boolean(picked[r.fullName])} onChange={() => toggle(r)} />
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{r.name}</span> {r.language && <Badge>{r.language}</Badge>}
                    <span className="block text-claim">{r.description ?? "No description"}</span>
                  </span>
                </label>
                {picked[r.fullName] && candidates.length > 0 && (
                  <div className="ml-6 mt-1 flex items-center gap-2 text-xs">
                    <span className="text-claim">Add as</span>
                    <Select value={picked[r.fullName]} onChange={(e) => setPicked((p) => ({ ...p, [r.fullName]: e.target.value }))} aria-label={`How to add ${r.name}`}>
                      <option value="new">a new project</option>
                      {candidates.map((c) => (
                        <option key={c.id} value={c.id}>
                          the repo of "{c.title}"
                        </option>
                      ))}
                    </Select>
                  </div>
                )}
              </li>
            ))}
            {!loading && visible.length === 0 && <li className="p-3 text-sm text-claim">{repos.length ? "No repositories match." : "No eligible repositories found."}</li>}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            {more && (
              <Button variant="outline" disabled={loading} onClick={() => load(page + 1)}>
                {loading ? "Loading..." : "Load older repositories"}
              </Button>
            )}
            <Button disabled={Object.keys(picked).length === 0 || importSel.isPending} onClick={() => importSel.mutate()}>
              {importSel.isPending ? "Adding..." : `Add ${Object.keys(picked).length || ""} selected`.replace("  ", " ")}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
