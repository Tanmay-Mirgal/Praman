import { Types } from "mongoose";
import { AIMOCK_ROLES, type AiMockConfig, type AiMockDifficulty, type AiMockLanguage, type AiMockRole } from "@praman/shared";
import { AiMockReport, AiMockSession, Roadmap, Skill, TargetRole, User } from "../../db/models";
import { ensureProfile } from "../profile/service";
import { sanitiseUntrusted } from "./llm";

/**
 * Student Profile Context Service. Builds ONE structured context from what the student already gave Praman
 * (resume text, skills, the projects and GitHub repositories THEY selected, achievements, target role, earlier
 * results and skill gaps). The same context is used by all three rounds.
 *
 * Everything free-text in here is student-authored or came from a document or repository, so it is sanitised and
 * only ever placed inside <<<DATA ... DATA>>> blocks. Only repository metadata the student already imported is used;
 * this service never calls GitHub.
 */

export interface InterviewContext {
  firstName: string;
  role: string; // the role chosen for this mock interview
  profileTargetRole: string | null;
  difficulty: AiMockDifficulty;
  education: { branch: string | null; gradYear: number | null };
  skills: Array<{ name: string; category: string }>;
  projects: Array<{
    title: string;
    description: string;
    contribution: string;
    skills: string[];
    repo: null | { fullName: string; description: string; language: string | null; languages: string[]; dependencies: string[]; topics: string[] };
  }>;
  achievements: Array<{ kind: string; title: string; organization: string; description: string }>;
  resumeText: string; // capped, sanitised
  skillGaps: string[];
  previous: Array<{ at: string; role: string; overall: number | null; weakest: string[]; strongest: string[] }>;
}

const list = (a: string[] | undefined, n: number, w = 40) => (a ?? []).slice(0, n).map((x) => sanitiseUntrusted(x, w));

export async function buildInterviewContext(userId: string, cfg: Pick<AiMockConfig, "role" | "difficulty">): Promise<InterviewContext> {
  const uid = new Types.ObjectId(userId);
  const [user, profile, roadmap, prior] = await Promise.all([
    User.findById(uid).lean(),
    ensureProfile(uid),
    Roadmap.findOne({ userId: uid }).lean(),
    AiMockReport.find({ userId: uid }).sort({ createdAt: -1 }).limit(3).lean(),
  ]);
  const sessions = prior.length ? await AiMockSession.find({ _id: { $in: prior.map((p) => p.sessionId) } }).select("config").lean() : [];
  const cfgBySession = new Map(sessions.map((s) => [String(s._id), s.config]));

  let roleSkills: string[] = [];
  if (user?.targetRole) {
    const esc = user.targetRole.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const tr = await TargetRole.findOne({ title: new RegExp(`^${esc}$`, "i") }).lean();
    if (tr) roleSkills = (await Skill.find({ _id: { $in: tr.requiredSkillIds } }).lean()).map((s) => s.label);
  }
  const have = new Set(profile.skills.map((s) => s.name.toLowerCase()));
  const gaps = new Set<string>();
  for (const s of roleSkills) if (!have.has(s.toLowerCase())) gaps.add(s);
  for (const m of roadmap?.milestones ?? []) if (!m.done && m.evidenceState !== "has_evidence") gaps.add(m.skill);

  return {
    firstName: sanitiseUntrusted((user?.name ?? "the student").split(/\s+/)[0], 30),
    role: cfg.role,
    profileTargetRole: user?.targetRole ? sanitiseUntrusted(user.targetRole, 60) : null,
    difficulty: cfg.difficulty,
    education: { branch: user?.branch ?? null, gradYear: (user?.gradYear as number | undefined) ?? null },
    skills: profile.skills.slice(0, 30).map((s) => ({ name: sanitiseUntrusted(s.name, 40), category: String(s.category) })),
    projects: profile.projects.slice(0, 6).map((p) => ({
      title: sanitiseUntrusted(p.title, 100),
      description: sanitiseUntrusted(p.description, 500),
      contribution: sanitiseUntrusted(p.contribution, 400),
      skills: list(p.skills, 12),
      repo: p.repo
        ? {
            fullName: sanitiseUntrusted(p.repo.fullName, 100),
            description: sanitiseUntrusted(p.repo.description, 300),
            language: p.repo.language ? sanitiseUntrusted(p.repo.language, 30) : null,
            languages: list(p.repo.languages, 8, 30),
            dependencies: list(p.repo.dependencies, 25, 40),
            topics: list(p.repo.topics, 10, 30),
          }
        : null,
    })),
    achievements: profile.achievements.slice(0, 10).map((a) => ({
      kind: String(a.kind),
      title: sanitiseUntrusted(a.title, 120),
      organization: sanitiseUntrusted(a.organization, 80),
      description: sanitiseUntrusted(a.description, 300),
    })),
    resumeText: sanitiseUntrusted(profile.resume?.text, 3500),
    skillGaps: [...gaps].slice(0, 10).map((g) => sanitiseUntrusted(g, 40)),
    previous: prior.map((p) => {
      const d = p.data as { summary?: { overall: number | null; weakest: string[]; strongest: string[] }; createdAt?: string };
      return {
        at: new Date(p.createdAt as Date).toISOString().slice(0, 10),
        role: String((cfgBySession.get(String(p.sessionId)) as { role?: string } | undefined)?.role ?? ""),
        overall: d.summary?.overall ?? null,
        weakest: list(d.summary?.weakest, 5, 60),
        strongest: list(d.summary?.strongest, 5, 60),
      };
    }),
  };
}

const bullets = (xs: string[]) => (xs.length ? xs.join(", ") : "none recorded");

/** The context as prompt text. Student-authored text is fenced as untrusted data. */
export function contextBlock(ctx: InterviewContext, opts: { resume?: boolean } = {}): string {
  const projects = ctx.projects
    .map(
      (p, i) =>
        `${i + 1}. ${p.title}${p.skills.length ? ` [${p.skills.join(", ")}]` : ""}\n   description: ${p.description || "(none)"}\n   student's contribution: ${p.contribution || "(not stated)"}` +
        (p.repo
          ? `\n   selected GitHub repository ${p.repo.fullName}: ${p.repo.description || "no description"}; languages ${bullets(p.repo.languages)}; dependencies ${bullets(p.repo.dependencies)}; topics ${bullets(p.repo.topics)}`
          : ""),
    )
    .join("\n");
  const ach = ctx.achievements.map((a) => `- ${a.kind}: ${a.title}${a.organization ? ` (${a.organization})` : ""}${a.description ? ` — ${a.description}` : ""}`).join("\n");
  const prev = ctx.previous.map((p) => `- ${p.at}${p.role ? ` ${p.role}` : ""}: overall ${p.overall ?? "n/a"}; weak: ${bullets(p.weakest)}; strong: ${bullets(p.strongest)}`).join("\n");
  return [
    "<<<DATA",
    `Student first name: ${ctx.firstName}`,
    `Mock interview role: ${ctx.role} (difficulty ${ctx.difficulty}). Profile target role: ${ctx.profileTargetRole ?? "not set"}.`,
    `Education: ${ctx.education.branch ?? "branch not stated"}${ctx.education.gradYear ? `, graduating ${ctx.education.gradYear}` : ""}.`,
    `Skills on the profile: ${ctx.skills.map((s) => s.name).join(", ") || "none"}.`,
    `Projects:\n${projects || "(none on the profile)"}`,
    `Achievements, certifications and internships:\n${ach || "(none)"}`,
    `Identified skill gaps: ${bullets(ctx.skillGaps)}.`,
    `Earlier mock interviews:\n${prev || "(none)"}`,
    opts.resume !== false && ctx.resumeText ? `Resume text (extract):\n${ctx.resumeText}` : "",
    "DATA>>>",
  ]
    .filter(Boolean)
    .join("\n");
}

// ---------------------------------------------------------------- recommended defaults

const ROLE_HINTS: Array<[RegExp, AiMockRole]> = [
  [/full[\s-]?stack/i, "Full-Stack Developer"],
  [/front[\s-]?end|ui\b|react developer/i, "Frontend Developer"],
  [/back[\s-]?end|api|server/i, "Backend Developer"],
  [/ml|machine learning|ai\b|data scien/i, "AI/ML Engineer"],
  [/data analyst|analyst|bi\b/i, "Data Analyst"],
  [/devops|sre|cloud|infrastructure/i, "DevOps Engineer"],
  [/mobile|android|ios|flutter|react native/i, "Mobile Application Developer"],
  [/software|sde|engineer|developer/i, "Software Development Engineer"],
];

export interface Recommendation {
  config: AiMockConfig;
  reasons: string[];
  source: "profile-rules";
}

/** Defaults derived from the saved profile and earlier attempts. Plain rules over real data, labelled as such. */
export function recommendFromContext(ctx: InterviewContext): Recommendation {
  const reasons: string[] = [];
  const target = ctx.profileTargetRole ?? "";
  const role: AiMockRole = ROLE_HINTS.find(([re]) => re.test(target))?.[1] ?? (AIMOCK_ROLES.find((r) => r === target) ?? "Software Development Engineer");
  if (target) reasons.push(`Your target role is "${target}".`);

  const names = ctx.skills.map((s) => s.name.toLowerCase());
  const has = (...k: string[]) => k.some((x) => names.some((n) => n === x || n.includes(x)));
  let language: AiMockLanguage = "python";
  if (has("java") && !has("javascript")) language = "java";
  else if (has("c++", "cpp")) language = "cpp";
  else if (has("typescript")) language = "typescript";
  else if (has("javascript", "node", "react") && !has("python")) language = "javascript";
  reasons.push(`Your profile lists ${names.length ? names.slice(0, 4).join(", ") : "no skills yet"}, so the coding round defaults to ${language}.`);

  let difficulty: AiMockDifficulty = "intermediate";
  const last = ctx.previous.find((p) => p.overall !== null);
  if (last && (last.overall as number) >= 75) {
    difficulty = "advanced";
    reasons.push(`Your last attempt scored ${last.overall}%, so the difficulty goes up.`);
  } else if (last && (last.overall as number) < 45) {
    difficulty = "beginner";
    reasons.push(`Your last attempt scored ${last.overall}%, so we start easier.`);
  } else if (!last && ctx.projects.length === 0 && ctx.skills.length < 4) {
    difficulty = "beginner";
    reasons.push("Your profile is still light on projects and skills, so we start at beginner.");
  } else if (!last && ctx.projects.length >= 2) reasons.push(`You have ${ctx.projects.length} projects to talk about, so intermediate is a fair start.`);

  const persona = ctx.projects.length ? "senior-swe" : "tech-recruiter";
  if (!ctx.projects.length) reasons.push("With no projects on your profile, a screening-style interviewer fits best.");
  return { config: { role, difficulty, persona, language, length: "standard" }, reasons, source: "profile-rules" };
}
