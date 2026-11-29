/** The aptitude deck mix and how it is cut into small batches. Pure: no I/O. */

export const PLAN: Array<{ category: string; share: number; guidance: string }> = [
  { category: "Quantitative aptitude", share: 0.24, guidance: "percentages, ratios, time-speed-distance, time and work, profit and loss, simple and compound interest, averages, number systems, permutations and combinations. Every numeric question MUST include a calc field." },
  { category: "Logical reasoning", share: 0.2, guidance: "series and patterns, syllogisms, blood relations, coding-decoding, direction sense, seating arrangements with few entities." },
  { category: "Verbal ability", share: 0.16, guidance: "reading comprehension with a SHORT passage included in the statement, sentence correction, synonyms/antonyms with context, para-jumbles written out, fill in the blanks." },
  { category: "Data interpretation", share: 0.14, guidance: "a small table or list of numbers written as plain text inside the statement, then a calculation question about it. Include a calc field." },
  { category: "Analytical reasoning", share: 0.14, guidance: "conditional statements, assumptions and conclusions, puzzles with clear constraints that have exactly one valid answer." },
  { category: "Problem-solving", share: 0.12, guidance: "word problems, estimation, algorithmic thinking puzzles (no code), optimisation with small numbers. Include a calc field when the answer is numeric." },
];

export const BATCH_SIZE = 5;

/** Retry policy for one batch (transport errors, unusable output, too few valid questions). Tests lower baseMs. */
export const batchRetry = { retries: 2, baseMs: 800 };

/**
 * Cuts `target` questions into batches of `size`. Category counts follow PLAN (largest remainder, so each category is
 * within one question of its share) and are interleaved, so every batch is a mix and the first batch is representative.
 */
export function planAptitudeBatches(target: number, size = BATCH_SIZE): Array<Array<{ category: string; n: number }>> {
  const raw = PLAN.map((p) => p.share * target);
  const left = raw.map(Math.floor);
  let short = target - left.reduce((a, b) => a + b, 0);
  [...raw.keys()]
    .sort((a, b) => raw[b] - Math.floor(raw[b]) - (raw[a] - Math.floor(raw[a])) || a - b)
    .forEach((i) => {
      if (short-- > 0) left[i]++;
    });
  const seq: number[] = [];
  while (seq.length < target) {
    let best = 0;
    left.forEach((n, i) => {
      if (n > left[best]) best = i;
    });
    left[best]--;
    seq.push(best);
  }
  const batches: Array<Array<{ category: string; n: number }>> = [];
  for (let i = 0; i < seq.length; i += size) {
    const counts = new Map<number, number>();
    for (const c of seq.slice(i, i + size)) counts.set(c, (counts.get(c) ?? 0) + 1);
    batches.push([...counts].sort((a, b) => a[0] - b[0]).map(([c, n]) => ({ category: PLAN[c].category, n })));
  }
  return batches;
}
