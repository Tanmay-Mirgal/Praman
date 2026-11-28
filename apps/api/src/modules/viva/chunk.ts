export interface Snippet {
  filePath: string;
  commitSha: string;
  text: string;
}

export const MAX_CHUNK_LINES = 80;
const MAX_LINE_LEN = 200;

const INFORMATIVE = /\b(function|class|def|if|else|for|while|return|await|async|try|catch|switch|case|public|private|import|const|let|=>)\b/;

/** Pick the most informative window of at most 80 lines (code-like lines score higher). */
export function pickChunk(content: string): string {
  const lines = content.replace(/\r/g, "").split("\n").map((l) => l.slice(0, MAX_LINE_LEN));
  if (lines.length <= MAX_CHUNK_LINES) return lines.join("\n").trim();

  const score = (l: string): number => {
    const t = l.trim();
    if (!t) return 0;
    if (t.startsWith("//") || t.startsWith("#") || t.startsWith("*") || t.startsWith("/*")) return 0.2;
    return INFORMATIVE.test(t) ? 2 : 1;
  };
  const scores = lines.map(score);
  let windowSum = scores.slice(0, MAX_CHUNK_LINES).reduce((a, b) => a + b, 0);
  let best = windowSum;
  let bestStart = 0;
  for (let i = 1; i + MAX_CHUNK_LINES <= lines.length; i++) {
    windowSum += scores[i + MAX_CHUNK_LINES - 1] - scores[i - 1];
    if (windowSum > best) {
      best = windowSum;
      bestStart = i;
    }
  }
  return lines.slice(bestStart, bestStart + MAX_CHUNK_LINES).join("\n").trim();
}
