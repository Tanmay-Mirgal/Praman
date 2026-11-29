import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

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
  const pct = (n: number) => (total ? (n / total) * 100 : 0);
  return (
    <Card>
      <CardContent className="flex flex-col gap-4 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">{role ? `Readiness for ${role}` : "Role readiness"}</p>
          <p className="mt-0.5 text-2xl font-semibold tabular-nums">
            {verified} of {total} core skills verified
          </p>
          <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-secondary" role="img" aria-label={`${verified} verified and ${backed} project-backed of ${total} core skills`}>
            <div className="bg-verified transition-[width]" style={{ width: `${pct(verified)}%` }} />
            <div className="bg-progress transition-[width]" style={{ width: `${pct(backed)}%` }} />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {backed ? `${backed} more ${backed === 1 ? "is" : "are"} backed by a GitHub project. ` : ""}
            {role ? "Only the core skills for your target role count here." : "Choose a target role on your profile to see your core skills."}
          </p>
        </div>
        {nextBundleTitle ? (
          <Button onClick={onVerifyNext} className="shrink-0">
            Verify next bundle: {nextBundleTitle}
          </Button>
        ) : (
          <p className="text-sm font-medium text-verified">Every core skill is verified.</p>
        )}
      </CardContent>
    </Card>
  );
}
