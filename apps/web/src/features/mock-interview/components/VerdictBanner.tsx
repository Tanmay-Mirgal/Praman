import type { RunVerdict } from "../schemas/types";
import { cn } from "@/lib/utils";

/** The headline of a run or submission, in the vocabulary students know from online judges. */
export function VerdictBanner({ verdict, passed, total, maxTimeMs, maxMemoryKb, final }: { verdict: RunVerdict | null; passed: number; total: number; maxTimeMs: number; maxMemoryKb: number; final?: boolean }) {
  if (!verdict) return null;
  const good = verdict === "Accepted";
  return (
    <div className={cn("mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-md border px-3 py-2 font-sans", good ? "border-seal/40 bg-seal-soft text-seal" : "border-alarm/40 bg-alarm-soft text-alarm")} role="status">
      <span className="text-base font-semibold">{verdict}</span>
      <span className="text-xs">{passed}/{total} {final ? "tests" : "visible tests"} passed</span>
      <span className="ml-auto text-xs opacity-80">{maxTimeMs} ms · {Math.round(maxMemoryKb / 1024)} MB</span>
    </div>
  );
}
