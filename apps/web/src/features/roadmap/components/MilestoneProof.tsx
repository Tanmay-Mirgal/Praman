"use client";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * Turns a finished step into real proof: submit a repository you created that uses the skill. Praman checks it on GitHub
 * (yours, not a fork, uses the skill). Ticking the step alone proves nothing and leaves the skill unverified.
 */
export function MilestoneProof({ milestoneId, skill, proof }: { milestoneId: string; skill: string; proof: { repoFullName: string } | null }) {
  const qc = useQueryClient();
  const [repo, setRepo] = useState("");
  const submit = useMutation({
    mutationFn: () => api(`/me/roadmap/milestones/${milestoneId}/proof`, { body: { repoFullName: repo.trim() } }),
    onSuccess: () => {
      setRepo("");
      void qc.invalidateQueries({ queryKey: ["roadmap"] });
      void qc.invalidateQueries({ queryKey: ["me-profile"] });
    },
  });
  if (proof)
    return (
      <section className="mt-4 rounded-lg bg-secondary p-3 text-sm" aria-label="Project proof">
        <Badge variant="progress">Project-backed</Badge>
        <p className="mt-1.5 text-muted-foreground">{proof.repoFullName} backs your {skill} skill. Pass a skill test to make it Verified.</p>
      </section>
    );
  return (
    <section className="mt-4 space-y-2 rounded-lg bg-secondary p-3 text-sm" aria-label="Submit project proof">
      <h3 className="font-semibold">Prove it with a project</h3>
      <p className="text-muted-foreground">Submit a GitHub repository you created that uses {skill}. We check it for you. Ticking the step does not prove the skill.</p>
      <label className="block">
        <span className="sr-only">GitHub repository</span>
        <Input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="your-username/your-repo" />
      </label>
      {submit.error && <p role="alert" className="text-destructive">{submit.error instanceof Error ? submit.error.message : "Could not check that repository"}</p>}
      <Button size="sm" disabled={repo.trim().length < 3 || submit.isPending} onClick={() => submit.mutate()}>
        {submit.isPending ? "Checking..." : "Submit repository"}
      </Button>
    </section>
  );
}
