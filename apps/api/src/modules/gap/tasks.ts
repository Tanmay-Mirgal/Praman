// Fixed learning-task templates per missing skill (static, no AI).
export function learningTask(label: string, state: string | null): string {
  switch (state) {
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
