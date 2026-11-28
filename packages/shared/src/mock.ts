// Mock Drive: deterministic per-student question selection, scoring and report (pure, no AI, no DB).
// Mock results are practice feedback. They NEVER feed eligibility or skill verification.

function hashSeed(s: string): number {
  let h = 1779033703 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return h >>> 0;
}

function rng(seed: string) {
  let a = hashSeed(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(arr: readonly T[], seed: string): T[] {
  const out = [...arr];
  const r = rng(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Same student + attempt number -> same set; different students -> different sets. */
export function selectQuestions<T>(pool: readonly T[], count: number, userId: string, attempt: number, salt = ""): T[] {
  return seededShuffle(pool, `${userId}:${attempt}:${salt}`).slice(0, Math.min(count, pool.length));
}

export interface ScoredQuestion {
  id: string;
  topic: string;
  answerIndex: number;
}

export interface TopicTally {
  correct: number;
  total: number;
}

export function scoreAptitude(
  questions: ScoredQuestion[],
  answers: Array<number | null | undefined>,
): { score: number; total: number; byTopic: Record<string, TopicTally> } {
  const byTopic: Record<string, TopicTally> = {};
  let score = 0;
  questions.forEach((q, i) => {
    const t = (byTopic[q.topic] ??= { correct: 0, total: 0 });
    t.total += 1;
    if (answers[i] === q.answerIndex) {
      t.correct += 1;
      score += 1;
    }
  });
  return { score, total: questions.length, byTopic };
}

export const MACHINE_POINTS_PER_PROBLEM = 10;

export function scoreMachine(
  problems: Array<{ id: string; topic: string; testCount: number }>,
  results: Array<{ problemId: string; passed: number }>,
): { score: number; total: number; problems: Array<{ id: string; topic: string; passed: number; testCount: number }> } {
  const rows = problems.map((p) => {
    const r = results.find((x) => x.problemId === p.id);
    const passed = Math.max(0, Math.min(p.testCount, Math.floor(r?.passed ?? 0)));
    return { id: p.id, topic: p.topic, passed, testCount: p.testCount };
  });
  const score = rows.reduce((s, p) => s + Math.round((p.passed / Math.max(1, p.testCount)) * MACHINE_POINTS_PER_PROBLEM), 0);
  return { score, total: problems.length * MACHINE_POINTS_PER_PROBLEM, problems: rows };
}

export interface MockReportInput {
  aptitude?: { score: number; total: number; byTopic: Record<string, TopicTally> } | null;
  machine?: { score: number; total: number; problems: Array<{ topic: string; passed: number; testCount: number }> } | null;
  interview?: { score: number; total: number; weakTopics: string[]; feedback: string[] } | null;
}

export interface MockReport {
  rounds: {
    aptitude: { score: number; total: number } | null;
    machine: { score: number; total: number } | null;
    interview: { score: number; total: number } | null;
  };
  score: number;
  total: number;
  percent: number;
  weakTopics: string[];
  marksLost: Array<{ round: "aptitude" | "machine" | "interview"; topic: string; lost: number }>;
  feedback: string[];
}

export function buildReport(input: MockReportInput): MockReport {
  const marksLost: MockReport["marksLost"] = [];
  const rounds: MockReport["rounds"] = { aptitude: null, machine: null, interview: null };

  if (input.aptitude) {
    rounds.aptitude = { score: input.aptitude.score, total: input.aptitude.total };
    for (const [topic, t] of Object.entries(input.aptitude.byTopic)) {
      if (t.total - t.correct > 0) marksLost.push({ round: "aptitude", topic, lost: t.total - t.correct });
    }
  }
  if (input.machine) {
    rounds.machine = { score: input.machine.score, total: input.machine.total };
    for (const p of input.machine.problems) {
      const lost = Math.round(((p.testCount - p.passed) / Math.max(1, p.testCount)) * MACHINE_POINTS_PER_PROBLEM);
      if (lost > 0) marksLost.push({ round: "machine", topic: p.topic, lost });
    }
  }
  if (input.interview) {
    rounds.interview = { score: input.interview.score, total: input.interview.total };
    const lost = input.interview.total - input.interview.score;
    if (lost > 0) {
      const topics = input.interview.weakTopics.length ? input.interview.weakTopics : ["interview answers"];
      topics.forEach((topic) => marksLost.push({ round: "interview", topic, lost: Math.max(1, Math.round(lost / topics.length)) }));
    }
  }

  const score = (rounds.aptitude?.score ?? 0) + (rounds.machine?.score ?? 0) + (rounds.interview?.score ?? 0);
  const total = (rounds.aptitude?.total ?? 0) + (rounds.machine?.total ?? 0) + (rounds.interview?.total ?? 0);

  const lostByTopic = new Map<string, number>();
  for (const m of marksLost) lostByTopic.set(m.topic, (lostByTopic.get(m.topic) ?? 0) + m.lost);
  const weakTopics = [...lostByTopic.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 4)
    .map(([t]) => t);

  return {
    rounds,
    score,
    total,
    percent: total ? Math.round((score / total) * 100) : 0,
    weakTopics,
    marksLost: marksLost.sort((a, b) => b.lost - a.lost),
    feedback: input.interview?.feedback ?? [],
  };
}
