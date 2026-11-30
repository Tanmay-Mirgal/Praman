import { Skeleton } from "./bits";

/** Placeholder for the problem pane while the challenge is being written and checked in the sandbox. */
export function ProblemSkeleton({ pending }: { pending: boolean }) {
  return (
    <div className="space-y-4 p-4" aria-busy={pending} aria-live="polite">
      <p className="text-sm text-muted-foreground" role="status">{pending ? "Preparing your challenge. It is written, then every test is run against a reference solution before you see it (about 20 to 40 seconds). The editor is ready: pick your language." : "The challenge could not be shown."}</p>
      <Skeleton className="h-6 w-2/3" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-11/12" />
      <Skeleton className="h-4 w-4/5" />
      <Skeleton className="h-20 w-full" />
    </div>
  );
}
