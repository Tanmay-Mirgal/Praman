import { roleSkills } from "./roadmap";
import { normSkill, sameSkill } from "./skills";
import type { SkillTier } from "./skillTiers";

/** One short assessment that verifies several related skills at once. Bundles are matched to roles by name. */
export interface SkillBundle {
  id: string;
  title: string;
  skills: string[];
  roles: RegExp;
}

export const SKILL_BUNDLES: SkillBundle[] = [
  { id: "frontend", title: "Frontend Stack", skills: ["JavaScript", "TypeScript", "HTML", "CSS", "React", "Tailwind CSS"], roles: /front.?end|web design|full.?stack|\bui\b/i },
  { id: "backend", title: "Backend & APIs", skills: ["Node.js", "Express", "REST APIs", "Git", "Testing"], roles: /back.?end|server|\bapi|full.?stack|java|software|sde/i },
  { id: "databases", title: "Databases", skills: ["SQL", "MongoDB", "PostgreSQL", "MySQL", "Redis"], roles: /back.?end|full.?stack|data|software|java|sde/i },
  { id: "foundations", title: "Programming Foundations", skills: ["Data Structures", "OOP", "System Design", "Git", "Testing"], roles: /software|sde|engineer|developer|programmer|java|back.?end|front.?end|full.?stack/i },
  { id: "java", title: "Java & Spring", skills: ["Java", "OOP", "Spring Boot", "SQL"], roles: /java/i },
  { id: "data", title: "Data & Analytics", skills: ["Python", "Pandas", "SQL", "Data Analysis", "Excel", "Tableau"], roles: /data|analy|machine|\bml\b/i },
  { id: "cloud", title: "Cloud & DevOps", skills: ["Docker", "Linux", "AWS", "CI/CD", "Kubernetes", "Git"], roles: /back.?end|devops|cloud|full.?stack|software|sde/i },
  { id: "ml", title: "ML Foundations", skills: ["Python", "Machine Learning", "Pandas", "PyTorch", "TensorFlow", "Data Analysis"], roles: /data scien|machine|\bml\b|\bai\b/i },
];

/** Bundles that fit a role. A role nothing matches still gets Programming Foundations. */
export function bundlesForRole(role: string): SkillBundle[] {
  const hits = SKILL_BUNDLES.filter((b) => b.roles.test(role));
  return hits.length ? hits : SKILL_BUNDLES.filter((b) => b.id === "foundations");
}

/** The bundle that would verify the most of the role's core skills that are not verified yet. Null when none would. */
export function nextBundle(role: string, tiers: Map<string, SkillTier>): SkillBundle | null {
  const open = roleSkills(role).filter((s) => tiers.get(normSkill(s)) !== "verified");
  let best: { bundle: SkillBundle; n: number } | null = null;
  for (const bundle of bundlesForRole(role)) {
    const n = bundle.skills.filter((s) => open.some((o) => sameSkill(o, s))).length;
    if (n > 0 && (!best || n > best.n)) best = { bundle, n };
  }
  return best?.bundle ?? null;
}

/** Bundle: 4 questions per skill. A skill passes at 3 of 4, but only if the whole bundle scored 60% (guards against lucky guesses). */
export const BUNDLE_TEST = { questionsPerSkill: 4, skillPassCorrect: 3, overallMinPercent: 60, minMinutes: 15, maxMinutes: 20 } as const;
/** Drive qualifier: 5 questions on each of the 1-2 missing must-have skills, 10 minutes, 4 of 5 per skill. */
export const QUALIFIER_TEST = { questionsPerSkill: 5, skillPassCorrect: 4, minutes: 10, maxSkills: 2 } as const;

export const bundleMinutes = (skillCount: number): number =>
  Math.min(BUNDLE_TEST.maxMinutes, Math.max(BUNDLE_TEST.minMinutes, Math.ceil(skillCount * BUNDLE_TEST.questionsPerSkill * 0.8)));

export interface GradedSkill {
  skill: string;
  correct: number;
  total: number;
  passed: boolean;
}

/**
 * Grades an assessment from the answer key results. `paperSkills` are the skills the paper covers; an answer for any
 * other skill is a bug and throws. A bundle is `passed` when at least one skill is verified, a qualifier only when all are.
 */
export function gradeAssessment(
  kind: "bundle" | "qualifier",
  answers: Array<{ skill: string; correct: boolean }>,
  paperSkills: string[],
): { perSkill: GradedSkill[]; percent: number; passedSkills: string[]; passed: boolean } {
  const perSkill: GradedSkill[] = paperSkills.map((skill) => ({ skill, correct: 0, total: 0, passed: false }));
  for (const a of answers) {
    const row = perSkill.find((s) => sameSkill(s.skill, a.skill));
    if (!row) throw new Error(`The answer for ${a.skill} is not in the paper`);
    row.total++;
    if (a.correct) row.correct++;
  }
  const answered = perSkill.filter((s) => s.total > 0);
  const total = answered.reduce((n, s) => n + s.total, 0);
  const correct = answered.reduce((n, s) => n + s.correct, 0);
  const percent = total ? Math.round((correct / total) * 100) : 0;
  const rule = kind === "bundle" ? BUNDLE_TEST : QUALIFIER_TEST;
  const overallOk = kind === "qualifier" || percent >= BUNDLE_TEST.overallMinPercent;
  for (const s of perSkill) s.passed = overallOk && s.total > 0 && s.correct >= rule.skillPassCorrect;
  const passedSkills = perSkill.filter((s) => s.passed).map((s) => s.skill);
  const passed = kind === "bundle" ? passedSkills.length > 0 : passedSkills.length === perSkill.length && perSkill.length > 0;
  return { perSkill, percent, passedSkills, passed };
}
