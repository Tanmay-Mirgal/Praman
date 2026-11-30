import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Readiness is scoped to the target role's core skills only. One call to action: verify the next bundle. */
export function RoleReadinessHeader({
  role,
  readiness,
  nextBundleTitle,
  onVerifyNext,
}: {
  role: string | null;
  readiness: { verified: number; projectBacked?: number; total: number; percent: number };
  nextBundleTitle: string | null;
  onVerifyNext: () => void;
}) {
  const { verified, total } = readiness;
  const backed = readiness.projectBacked ?? 0;
  const missing = Math.max(0, total - verified - backed);
  const pct = total ? Math.round((verified / total) * 100) : 0;
  const r = 40;
  const c = 2 * Math.PI * r;
  const vArc = total ? (verified / total) * c : 0;
  const bArc = total ? (backed / total) * c : 0;
  return (
    <section className="relative overflow-hidden rounded-2xl border border-sidebar-border bg-sidebar p-6 text-sidebar-foreground md:p-8">
      <div className="bg-grid-dark pointer-events-none absolute inset-0" />
      <div className="pointer-events-none absolute -right-16 -top-20 size-64 rounded-full bg-primary/30 blur-3xl" />
      <div className="relative flex flex-col gap-8 md:flex-row md:items-center">
        <div className="relative size-36 shrink-0" role="img" aria-label={`${verified} verified and ${backed} project-backed of ${total} core skills`}>
          <svg viewBox="0 0 100 100" className="size-full -rotate-90">
            <circle cx="50" cy="50" r={r} fill="none" strokeWidth="8" className="stroke-white/10" />
            <circle cx="50" cy="50" r={r} fill="none" strokeWidth="8" strokeDasharray={`${bArc} ${c}`} strokeDashoffset={-vArc} style={{ stroke: "hsl(var(--project))" }} />
            <circle cx="50" cy="50" r={r} fill="none" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${vArc} ${c}`} style={{ stroke: "hsl(var(--verified-fg))" }} />
          </svg>
          <span className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="metric text-4xl font-medium leading-none tracking-tight text-white">{pct}</span>
            <span className="mt-1 text-[11px] text-white/45">% verified</span>
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <p className="metric text-xs uppercase tracking-[0.18em] text-white/50">{role ? `Readiness for ${role}` : "Role readiness"}</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white md:text-3xl">
            <span className="metric">{verified}</span> of <span className="metric">{total}</span> core skills verified
          </h2>
          <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <div className="flex items-center gap-2">
              <i className="size-2 rounded-full" style={{ background: "hsl(var(--verified-fg))" }} />
              <dt className="text-white/50">Verified</dt>
              <dd className="metric text-white">{verified}</dd>
            </div>
            <div className="flex items-center gap-2">
              <i className="size-2 rounded-full bg-project" />
              <dt className="text-white/50">Project-backed</dt>
              <dd className="metric text-white">{backed}</dd>
            </div>
            <div className="flex items-center gap-2">
              <i className="size-2 rounded-full bg-white/25" />
              <dt className="text-white/50">To prove</dt>
              <dd className="metric text-white">{missing}</dd>
            </div>
          </dl>
          <p className="mt-3 max-w-lg text-xs text-sidebar-muted">{role ? "Only the core skills for your target role count here." : "Choose a target role on your profile to see your core skills."}</p>
        </div>

        <div className="shrink-0">
          {nextBundleTitle ? (
            <Button onClick={onVerifyNext} size="lg" className="bg-white text-sidebar hover:bg-white/90">
              Verify {nextBundleTitle}
              <ArrowRight aria-hidden />
            </Button>
          ) : (
            <p className="text-sm font-medium" style={{ color: "hsl(var(--verified-fg))" }}>
              Every core skill is verified.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
