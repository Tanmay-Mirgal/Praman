// Fixed learning-task templates per missing skill (static, no AI).
export function learningTask(label: string, state: string | null): string {
  switch (state) {
    case "observed":
      return `GitHub shows ${label} in your repos, but no file proves your own work yet. Commit a small, clearly ${label} file or project of your own, then re-import.`;
    case "evidence_linked":
      return `You already have evidence for ${label}. Start the "Defend your repo" viva to get it verified.`;
    case "expired":
      return `Your ${label} verification expired. Re-run the viva on a recent repo to renew it.`;
    case "claimed":
      return `Build and push a small project using ${label} to a public GitHub repo, import it, then defend it.`;
    default:
      return `Claim ${label}, then build and push a small project using it, import it, and defend it.`;
  }
}

// Weak mock-drive topics -> tasks that PRODUCE new evidence (a repo to import and defend), not just reading.
const TOPIC_TASKS: Record<string, string> = {
  sql: "Do 2 SQL practice sets (joins, GROUP BY/HAVING), then build a mini project with a real schema, push it, import it and defend it.",
  quant: "Solve 25 quantitative problems (time and work, percentages), then retake the mock drive to check the gain.",
  logical: "Do 3 timed logical-reasoning sets, writing down the pattern for every miss, then retake the mock drive.",
  verbal: "Read one technical article a day and summarise it in 3 lines for a week, then retake the mock drive.",
  arrays: "Solve 10 array problems, push the solutions to a public repo with tests, import it and defend one.",
  strings: "Solve 10 string problems, push them with tests to a public repo, import it and defend one.",
  hashing: "Build a small cache or word-counter that uses hash maps, push it with tests, import it and defend it.",
  recursion: "Implement 5 recursive solutions with memoisation in a public repo, import it and defend one.",
  sorting: "Implement merge sort and quick sort with tests in a public repo, import it and defend the complexity.",
  stacks: "Build a small expression evaluator using a stack, push it with tests, import it and defend it.",
};

export function topicTask(topic: string): string {
  return (
    TOPIC_TASKS[topic.toLowerCase()] ??
    `Build a small project that exercises "${topic}", push it to GitHub with tests, import it and defend it in the viva.`
  );
}
