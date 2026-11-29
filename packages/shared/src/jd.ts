import { z } from "zod";
import { canonicalLabel, normSkill } from "./skills";

/** What the model may say about a job description. Everything here is checked and capped by normalizeJdParse. */
export const jdParseSchema = z.object({
  mustHave: z.array(z.string()).default([]),
  goodToHave: z.array(z.string()).default([]),
  minCgpa: z.number().nullable().default(null),
  maxBacklogs: z.number().nullable().default(null),
  allowedBranches: z.array(z.string()).default([]),
  ctcLpa: z.number().nullable().default(null),
  notes: z.string().default(""),
});
export type JdParse = z.infer<typeof jdParseSchema>;

export const MUST_HAVE_CAP = 5;
const GOOD_TO_HAVE_CAP = 10;

export interface NormalizedJd {
  mustHave: string[];
  goodToHave: string[];
  minCgpa: number | null;
  maxBacklogs: number | null;
  allowedBranches: string[];
  ctcLpa: number | null;
  notes: string;
}

const dedupe = (xs: string[], key: (s: string) => string) => {
  const seen = new Set<string>();
  return xs.filter((x) => (seen.has(key(x)) ? false : (seen.add(key(x)), true)));
};

/** Turns an untrusted model reply into reviewable draft fields. The officer still edits and publishes; nothing is saved here. */
export function normalizeJdParse(raw: JdParse): NormalizedJd {
  const skills = (xs: string[]) => xs.map((s) => canonicalLabel(s.trim())).filter(Boolean);
  const mustHave = dedupe(skills(raw.mustHave), normSkill).slice(0, MUST_HAVE_CAP);
  const goodToHave = dedupe(skills(raw.goodToHave), normSkill).filter((g) => !mustHave.some((m) => normSkill(m) === normSkill(g))).slice(0, GOOD_TO_HAVE_CAP);
  const num = (n: number | null, ok: (n: number) => boolean) => (typeof n === "number" && Number.isFinite(n) && ok(n) ? n : null);
  return {
    mustHave,
    goodToHave,
    minCgpa: num(raw.minCgpa, (n) => n >= 0 && n <= 10),
    maxBacklogs: num(raw.maxBacklogs, (n) => Number.isInteger(n) && n >= 0 && n <= 50),
    allowedBranches: dedupe(raw.allowedBranches.map((b) => b.trim()).filter(Boolean), (b) => b.toLowerCase()),
    ctcLpa: num(raw.ctcLpa, (n) => n > 0 && n <= 500),
    notes: raw.notes.trim().slice(0, 500),
  };
}
