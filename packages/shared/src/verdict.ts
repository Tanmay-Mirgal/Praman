/** A LeetCode-style verdict for one run of the student's code, derived only from what the sandbox measured. */
export type RunVerdict = "Accepted" | "Wrong Answer" | "Time Limit Exceeded" | "Runtime Error" | "Compilation Error" | "Memory Limit Exceeded";

export function verdictOf(compile: { ok: boolean }, results: Array<{ passed: boolean; status: string }>): RunVerdict {
  if (!compile.ok) return "Compilation Error";
  const failed = results.find((r) => !r.passed);
  if (!failed) return results.length ? "Accepted" : "Wrong Answer";
  switch (failed.status) {
    case "timeout":
      return "Time Limit Exceeded";
    case "memory_limit":
      return "Memory Limit Exceeded";
    case "runtime_error":
    case "output_limit":
    case "internal_error":
      return "Runtime Error";
    default:
      return "Wrong Answer";
  }
}
