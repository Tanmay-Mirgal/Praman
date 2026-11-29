import type { SkillCategory, SkillStatus } from "./types";

export interface CatalogSkill {
  label: string;
  category: SkillCategory;
  aliases?: string[];
}

export const SKILL_CATALOG: CatalogSkill[] = [
  { label: "JavaScript", category: "language", aliases: ["JS"] },
  { label: "TypeScript", category: "language", aliases: ["TS"] },
  { label: "Python", category: "language" },
  { label: "Java", category: "language" },
  { label: "C", category: "language" },
  { label: "C++", category: "language", aliases: ["CPP"] },
  { label: "C#", category: "language", aliases: ["CSharp"] },
  { label: "Go", category: "language", aliases: ["Golang"] },
  { label: "Rust", category: "language" },
  { label: "Kotlin", category: "language" },
  { label: "Swift", category: "language" },
  { label: "PHP", category: "language" },
  { label: "Ruby", category: "language" },
  { label: "R", category: "language" },
  { label: "HTML", category: "language" },
  { label: "CSS", category: "language" },
  { label: "React", category: "framework", aliases: ["ReactJS", "React.js"] },
  { label: "Next.js", category: "framework", aliases: ["NextJS"] },
  { label: "Vue", category: "framework", aliases: ["VueJS", "Vue.js"] },
  { label: "Angular", category: "framework" },
  { label: "Node.js", category: "framework", aliases: ["NodeJS", "Node"] },
  { label: "Express", category: "framework", aliases: ["ExpressJS", "Express.js"] },
  { label: "Spring Boot", category: "framework", aliases: ["Spring"] },
  { label: "Django", category: "framework" },
  { label: "Flask", category: "framework" },
  { label: "FastAPI", category: "framework" },
  { label: "Tailwind CSS", category: "framework", aliases: ["Tailwind"] },
  { label: "TensorFlow", category: "framework" },
  { label: "PyTorch", category: "framework" },
  { label: "SQL", category: "database" },
  { label: "MongoDB", category: "database", aliases: ["Mongo"] },
  { label: "PostgreSQL", category: "database", aliases: ["Postgres"] },
  { label: "MySQL", category: "database" },
  { label: "Redis", category: "database" },
  { label: "SQLite", category: "database" },
  { label: "Git", category: "tool" },
  { label: "Docker", category: "tool" },
  { label: "Linux", category: "tool" },
  { label: "AWS", category: "tool" },
  { label: "Kubernetes", category: "tool", aliases: ["K8s"] },
  { label: "CI/CD", category: "tool" },
  { label: "Pandas", category: "tool" },
  { label: "Excel", category: "tool" },
  { label: "Tableau", category: "tool" },
  { label: "Data Structures", category: "concept", aliases: ["DSA"] },
  { label: "REST APIs", category: "concept", aliases: ["REST", "REST API"] },
  { label: "Machine Learning", category: "concept", aliases: ["ML"] },
  { label: "Data Analysis", category: "concept" },
  { label: "System Design", category: "concept" },
  { label: "Testing", category: "concept", aliases: ["Unit Testing"] },
  { label: "OOP", category: "concept", aliases: ["Object Oriented Programming"] },
];

export const TARGET_ROLES: Array<{ title: string; skills: string[] }> = [
  { title: "Backend Developer", skills: ["Node.js", "Express", "SQL", "MongoDB", "REST APIs", "Git"] },
  { title: "Data Analyst", skills: ["Python", "SQL", "Pandas", "Excel", "Data Analysis", "Tableau"] },
  { title: "Full-Stack Developer", skills: ["JavaScript", "TypeScript", "React", "Node.js", "MongoDB", "Git"] },
];

const ALIAS = new Map<string, string>();
const CATEGORY = new Map<string, SkillCategory>();
for (const s of SKILL_CATALOG) {
  const key = s.label.toLowerCase();
  ALIAS.set(key, key);
  CATEGORY.set(key, s.category);
  for (const a of s.aliases ?? []) ALIAS.set(a.toLowerCase(), key);
}

/** Lower-cased canonical form used to compare skills ("NodeJS" and "Node.js" are the same). */
export const normSkill = (s: string): string => {
  const k = s.trim().toLowerCase().replace(/\s+/g, " ");
  return ALIAS.get(k) ?? k;
};
export const sameSkill = (a: string, b: string): boolean => normSkill(a) === normSkill(b);

/** Canonical display label if the skill is in the catalog, otherwise the trimmed input. */
export function canonicalLabel(s: string): string {
  const k = normSkill(s);
  return SKILL_CATALOG.find((c) => c.label.toLowerCase() === k)?.label ?? s.trim();
}
export const categoryOf = (s: string): SkillCategory => CATEGORY.get(normSkill(s)) ?? "tool";

// ---- Skill status: three plain labels, always with what supports them ----

export interface SkillSupport {
  type: "project" | "achievement" | "assessment" | "officer";
  label: string;
}

export interface AssessmentResult {
  topic: string;
  correct: number;
  total: number;
  attemptNo: number;
  /** "skilltest" results are only ever passed attempts, so they verify the skill on their own. */
  source?: "mock" | "skilltest";
  /** When the attempt finished, if known. Used for proof expiry; results without it never expire. */
  at?: string;
}

/** The per-skill AI test: 10 multiple-choice questions, 12 minutes, 80% to pass. Passing verifies the skill and earns a badge. */
export const SKILL_TEST = { questions: 10, minutes: 12, passPercent: 80 } as const;

export interface StatusInput {
  projects: Array<{ title: string; skills: string[] }>;
  achievements: Array<{ title: string; skills?: string[] }>;
  assessments: AssessmentResult[];
  confirmations: Array<{ skill: string; note?: string }>;
}

/** Rubric for "Verified by assessment": at least 5 scored items on the topic and 70% correct. */
export const VERIFY_RUBRIC = { minItems: 5, minPercent: 70 } as const;

export function skillStatus(name: string, input: StatusInput): { status: SkillStatus; support: SkillSupport[] } {
  const support: SkillSupport[] = [];
  let verified = false;

  for (const c of input.confirmations) {
    if (sameSkill(c.skill, name)) {
      verified = true;
      support.push({ type: "officer", label: "Confirmed by a placement officer" + (c.note ? `: ${c.note}` : "") });
    }
  }
  for (const a of input.assessments) {
    if (!sameSkill(a.topic, name) || a.total === 0) continue;
    const pct = Math.round((a.correct / a.total) * 100);
    if (a.source === "skilltest") {
      verified = true;
      support.push({ type: "assessment", label: `Skill test passed: ${a.correct}/${a.total} (${pct}%) on ${a.topic}, attempt ${a.attemptNo}` });
      continue;
    }
    const passes = a.total >= VERIFY_RUBRIC.minItems && pct >= VERIFY_RUBRIC.minPercent;
    if (passes) verified = true;
    support.push({
      type: "assessment",
      label: `Mock assessment ${a.attemptNo}: ${a.correct}/${a.total} on ${a.topic} (${pct}%)${passes ? ", meets the rubric" : ""}`,
    });
  }
  for (const p of input.projects) {
    if (p.skills.some((s) => sameSkill(s, name))) support.push({ type: "project", label: `Project: ${p.title}` });
  }
  for (const a of input.achievements) {
    if ((a.skills ?? []).some((s) => sameSkill(s, name))) support.push({ type: "achievement", label: `Achievement: ${a.title}` });
  }
  const status: SkillStatus = verified ? "verified" : support.length ? "evidence_linked" : "self_declared";
  return { status, support };
}
