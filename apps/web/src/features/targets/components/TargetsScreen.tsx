"use client";
import { EmptyState } from "@/components/shared/EmptyState";
import { Loading } from "@/components/shared/Loader";
import { PageHeader } from "@/components/shared/PageHeader";
import { useTargets } from "../hooks/useTargets";
import { CompanyFitCard } from "./CompanyFitCard";

/** Target companies: who is hiring now, ranked by how well your verified skills fit, with the exact gap for each. */
export function TargetsScreen() {
  const { companies, isLoading, error } = useTargets();
  return (
    <div className="space-y-5">
      <PageHeader title="Target companies" hint="Companies hiring now, best fit first. Fit counts verified skills most, project-backed less, claimed least." />
      {isLoading && <Loading />}
      {error && <p role="alert" className="text-sm text-destructive">Could not load companies. Try again in a moment.</p>}
      {!isLoading && !error && companies.length === 0 && <EmptyState title="No companies are hiring right now" description="Your placement officer publishes drives here. Check back soon, or verify more skills in the meantime." action={{ label: "Open Skills", href: "/student/skills" }} />}
      <div className="space-y-3">
        {companies.map((c, i) => (
          <CompanyFitCard key={c.driveId} c={c} rank={i + 1} />
        ))}
      </div>
    </div>
  );
}
