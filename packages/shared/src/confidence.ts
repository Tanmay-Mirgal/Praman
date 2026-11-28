// Evidence confidence + commit coherence (pure, no AI).
// Coherence flags NEVER block verification and NEVER claim a student used AI. They only lower the
// confidence number and tell a reviewer where to look more closely.

const DAY = 24 * 3600 * 1000;

export type CoherenceCode = "single_dump" | "burst";

export interface CoherenceFlag {
  code: CoherenceCode;
  label: string;
  detail: string;
}

/** Looks at WHEN authored commits happened relative to how much code exists. */
export function coherenceFlags(input: { commitDates: Array<Date | string | undefined>; fileCount: number; commitCount: number }): CoherenceFlag[] {
  const flags: CoherenceFlag[] = [];
  if (input.fileCount >= 8 && input.commitCount <= 2) {
    flags.push({
      code: "single_dump",
      label: "Few commits for the amount of code",
      detail: `${input.fileCount} files but only ${input.commitCount} commit(s) by the student. Worth asking how the code was built up.`,
    });
  }
  const times = input.commitDates
    .filter((d): d is Date | string => Boolean(d))
    .map((d) => new Date(d).getTime())
    .filter((t) => !Number.isNaN(t))
    .sort((a, b) => a - b);
  if (times.length >= 4) {
    let best = 0;
    for (let i = 0, j = 0; i < times.length; i++) {
      while (times[i] - times[j] > DAY) j++;
      best = Math.max(best, i - j + 1);
    }
    if (best / times.length >= 0.8) {
      flags.push({
        code: "burst",
        label: "Most commits within one day",
        detail: `${best} of ${times.length} commits fall inside a single 24 hour window.`,
      });
    }
  }
  return flags;
}

export interface ConfidenceInput {
  authoredCommits: number;
  evidenceFiles: number;
  repoCount: number;
  lastCommitAt?: Date | string | null;
  hasTests: boolean;
  hasCI: boolean;
  flags: CoherenceFlag[];
  now?: Date;
}

export interface ConfidenceFactor {
  key: "commits" | "recency" | "breadth" | "tests" | "ci" | "coherence";
  label: string;
  value: number; // 0..1
  weight: number;
  note: string;
}

export interface Confidence {
  score: number; // 0..1
  factors: ConfidenceFactor[];
  flags: CoherenceFlag[];
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export function computeConfidence(i: ConfidenceInput): Confidence {
  const now = (i.now ?? new Date()).getTime();
  const days = i.lastCommitAt ? (now - new Date(i.lastCommitAt).getTime()) / DAY : null;
  const recency = days === null || Number.isNaN(days) ? 0.3 : days <= 30 ? 1 : days >= 365 ? 0.1 : 1 - ((days - 30) / 335) * 0.9;
  const breadth = clamp01((i.repoCount + i.evidenceFiles / 3) / 4);
  const coherence = clamp01(1 - 0.5 * i.flags.length);

  const factors: ConfidenceFactor[] = [
    { key: "commits", label: "Commits you authored", weight: 0.25, value: clamp01(i.authoredCommits / 20), note: `${i.authoredCommits} authored commit(s); 20 or more scores full marks` },
    { key: "recency", label: "Recent activity", weight: 0.2, value: clamp01(recency), note: days === null ? "No commit date available" : `Last commit ${Math.max(0, Math.round(days))} day(s) ago` },
    { key: "breadth", label: "Breadth of evidence", weight: 0.2, value: breadth, note: `${i.repoCount} repo(s), ${i.evidenceFiles} file(s)` },
    { key: "tests", label: "Tests present", weight: 0.15, value: i.hasTests ? 1 : 0, note: i.hasTests ? "Test files found" : "No test files found" },
    { key: "ci", label: "CI configured", weight: 0.1, value: i.hasCI ? 1 : 0, note: i.hasCI ? "CI workflow found" : "No CI workflow found" },
    { key: "coherence", label: "Commit history looks natural", weight: 0.1, value: coherence, note: i.flags.length ? i.flags.map((f) => f.label).join("; ") : "No unusual pattern" },
  ];
  const score = factors.reduce((s, f) => s + f.weight * f.value, 0);
  return { score: Math.round(score * 100) / 100, factors, flags: i.flags };
}

export const TEST_PATH = /(^|\/)(__tests__|tests?|spec)\/|\.(test|spec)\.[cm]?[jt]sx?$|_test\.(go|py)$|(^|\/)test_[^/]+\.py$|Test\.java$/i;
export const CI_PATH = /^\.github\/workflows\/|^\.gitlab-ci\.yml$|^Jenkinsfile$|^\.travis\.yml$|^\.circleci\//;
