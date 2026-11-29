import { hashObject } from "./hash";
import { canonicalLabel, normSkill, sameSkill, type SkillSupport } from "./skills";
import type { SkillCategory, SkillStatus } from "./types";

export type EvidenceState = "no_evidence_yet" | "self_declared" | "has_evidence";

export interface RoadmapSkill {
  name: string;
  category: SkillCategory;
  status: SkillStatus;
  support: SkillSupport[];
}
export interface RoadmapContext {
  targetRole: string;
  skills: RoadmapSkill[];
  projects: Array<{ title: string; description: string; contribution: string; skills: string[] }>;
  achievements: Array<{ title: string; kind: string; skills: string[] }>;
  mock: { percent: number; weakTopics: string[]; attemptNo: number } | null;
  /** Skills requested by published drives (counts over the sample of published drives). */
  driveDemand: Array<{ skill: string; drives: number; total: number }>;
}

export interface RoadmapMilestone {
  key: string;
  skill: string;
  evidenceState: EvidenceState;
  whyItMatters: string;
  evidenceUsed: string[];
  task: { title: string; deliverable: string };
  completionCheck: string;
}

/** Everything the roadmap may cite. The AI can only reference these ids; the server drops others. */
export interface LedgerItem {
  id: string;
  text: string;
}

export function buildLedger(ctx: RoadmapContext): LedgerItem[] {
  const out: LedgerItem[] = [];
  for (const s of ctx.skills) {
    out.push({
      id: `skill:${normSkill(s.name)}`,
      text: `${s.name} is ${s.status.replace("_", " ")}${s.support.length ? ` (${s.support.map((x) => x.label).join("; ")})` : " (no supporting evidence)"}`,
    });
  }
  for (const p of ctx.projects) {
    out.push({
      id: `project:${p.title.toLowerCase()}`,
      text: `Project "${p.title}": ${p.contribution || p.description || "no description"} [skills: ${p.skills.join(", ") || "none listed"}]`,
    });
  }
  for (const a of ctx.achievements) out.push({ id: `achievement:${a.title.toLowerCase()}`, text: `${a.kind}: ${a.title}` });
  if (ctx.mock) {
    out.push({
      id: "mock:latest",
      text: `Mock attempt ${ctx.mock.attemptNo} scored ${ctx.mock.percent}%; weak topics: ${ctx.mock.weakTopics.join(", ") || "none recorded"}`,
    });
  }
  for (const d of ctx.driveDemand) out.push({ id: `drive:${normSkill(d.skill)}`, text: `${d.skill} appears in ${d.drives} of ${d.total} published drives` });
  return out;
}

/** Changes whenever something a roadmap is based on changes; used to offer (not force) an update. */
export function profileFingerprint(ctx: RoadmapContext): string {
  return hashObject({
    role: ctx.targetRole.toLowerCase(),
    skills: ctx.skills.map((s) => [normSkill(s.name), s.status]).sort(),
    projects: ctx.projects.map((p) => [p.title.toLowerCase(), p.skills.map(normSkill).sort(), p.contribution]).sort(),
    achievements: ctx.achievements.map((a) => a.title.toLowerCase()).sort(),
    mock: ctx.mock ? [ctx.mock.attemptNo, ctx.mock.percent] : null,
  });
}

// ---- Offline template roadmap (used only when no AI model is configured; labelled as such) ----

type Anchor = string | null;
interface SkillPlan {
  why: string;
  fresh: (a: Anchor) => { title: string; deliverable: string };
  deepen?: (project: string) => { title: string; deliverable: string };
  check: string;
}

const PLANS: Record<string, SkillPlan> = {
  sql: {
    why: "Almost every backend and analyst role queries relational data, and interviews test joins and indexing.",
    fresh: (a) => ({
      title: a ? `Add a relational table to "${a}", write three joins, then add an index and compare query plans` : "Build a 3-table schema and write 5 queries with joins and GROUP BY",
      deliverable: "A SQL file plus EXPLAIN output before and after adding an index, committed to your repo",
    }),
    deepen: (p) => ({ title: `Add an index to the slowest query in "${p}" and compare query plans`, deliverable: "EXPLAIN output before and after, with a two-line note on what changed" }),
    check: "Your EXPLAIN output shows the index being used and a lower cost than before.",
  },
  "node.js": {
    why: "Server-side JavaScript is the stack most campus backend drives hire for.",
    fresh: (a) => ({ title: a ? `Rebuild one endpoint of "${a}" in Node.js with proper error handling` : "Build a small Node.js service with two endpoints and error handling", deliverable: "A repo with a README showing how to run it" }),
    deepen: (p) => ({ title: `Add request validation and centralised error handling to "${p}"`, deliverable: "A commit adding validation middleware and a test for a bad request" }),
    check: "A malformed request returns a 400 with a clear message, shown in a test.",
  },
  express: {
    why: "Express is the most common Node.js framework in backend interviews.",
    fresh: () => ({ title: "Build a CRUD REST API with Express and route-level middleware", deliverable: "A repo with 4 routes and a Postman/curl collection" }),
    deepen: (p) => ({ title: `Add authentication middleware and rate limiting to "${p}"`, deliverable: "A commit with the middleware and a test that proves an unauthenticated call is rejected" }),
    check: "An unauthenticated request is rejected and an authenticated one succeeds.",
  },
  "rest apis": {
    why: "Designing clean APIs is a core backend interview topic.",
    fresh: () => ({ title: "Design a REST API for a small domain: resources, status codes, pagination", deliverable: "An OpenAPI or markdown spec and a working implementation of two resources" }),
    deepen: (p) => ({ title: `Add pagination and consistent error responses to "${p}"`, deliverable: "A commit and a README section documenting the response format" }),
    check: "List endpoints accept page and limit and every error uses one JSON shape.",
  },
  mongodb: {
    why: "Document databases are widely used with Node.js stacks and appear in many JDs.",
    fresh: (a) => ({ title: a ? `Model one entity of "${a}" in MongoDB and add a compound index` : "Model a blog (users, posts, comments) in MongoDB and add a compound index", deliverable: "Schema code and explain() output showing the index is used" }),
    deepen: (p) => ({ title: `Run explain() on the main query in "${p}" and add the index it needs`, deliverable: "Before/after explain() output in your README" }),
    check: "explain() shows an index scan instead of a collection scan.",
  },
  git: {
    why: "Teams expect clean version-control habits from day one.",
    fresh: () => ({ title: "Contribute to a repo through a branch and pull request, then resolve one merge conflict", deliverable: "A merged pull request link" }),
    check: "You can show a merged PR and explain how you resolved the conflict.",
  },
  testing: {
    why: "Showing tests on a project separates strong candidates from the rest.",
    fresh: (a) => ({ title: a ? `Add unit tests to "${a}" covering the main happy path and two failures` : "Write unit tests for a small module: happy path plus two failure cases", deliverable: "A test suite that passes in CI or locally with a screenshot of the run" }),
    check: "The test command passes and at least one test fails when you break the code on purpose.",
  },
  docker: {
    why: "Containerised deployment is a common expectation in backend roles.",
    fresh: (a) => ({ title: a ? `Containerise "${a}" with a Dockerfile and docker compose` : "Containerise a small web app with a Dockerfile", deliverable: "A Dockerfile and instructions that run the app with one command" }),
    check: "docker compose up starts the app from a clean machine.",
  },
  "system design": {
    why: "Mid-round interviews ask you to sketch how a system scales.",
    fresh: (a) => ({ title: a ? `Write a one-page design of how "${a}" would handle 100x traffic` : "Design a URL shortener on one page: data model, API, caching, scaling", deliverable: "A one-page diagram and notes" }),
    check: "You can explain the main bottleneck and one trade-off aloud in two minutes.",
  },
  "data structures": {
    why: "Coding rounds in nearly every campus drive test arrays, hash maps, trees and graphs.",
    fresh: () => ({ title: "Solve 15 problems: 5 array/hash map, 5 tree, 5 graph, and write down the pattern for each", deliverable: "A notes file listing each problem, its pattern and complexity" }),
    check: "You can solve a fresh medium problem from each group within 30 minutes.",
  },
  oop: {
    why: "Object-oriented design questions are standard in Java and C++ interviews.",
    fresh: () => ({ title: "Model a parking lot with classes, interfaces and one design pattern", deliverable: "A small repo with a class diagram" }),
    check: "You can justify each class boundary in a mock interview answer.",
  },
  javascript: {
    why: "JavaScript fundamentals (closures, async, the event loop) are tested in web interviews.",
    fresh: () => ({ title: "Build a small app that uses async/await, fetch and array methods without a framework", deliverable: "A repo with a demo link" }),
    deepen: (p) => ({ title: `Refactor callbacks in "${p}" to async/await and add error handling`, deliverable: "A before/after diff in a pull request" }),
    check: "No unhandled promise rejections when the network call fails.",
  },
  typescript: {
    why: "Typed code is increasingly expected in full-stack roles.",
    fresh: (a) => ({ title: a ? `Migrate one module of "${a}" to TypeScript with strict mode` : "Write a small TypeScript module with strict mode and generics", deliverable: "A repo where `tsc --noEmit` passes" }),
    check: "tsc --noEmit passes with strict enabled.",
  },
  react: {
    why: "React is the default front-end library in campus full-stack drives.",
    fresh: () => ({ title: "Build a small React app with state, effects and a form with validation", deliverable: "A deployed demo link and repo" }),
    deepen: (p) => ({ title: `Add loading, error and empty states to the main screen of "${p}"`, deliverable: "Screenshots of the three states in your README" }),
    check: "Each of the three states renders when you simulate it.",
  },
  python: {
    why: "Python is the base language for analytics and data roles.",
    fresh: () => ({ title: "Write a script that loads a CSV, cleans it and prints three summary insights", deliverable: "A notebook or script with output" }),
    check: "The script runs end to end on a fresh clone.",
  },
  pandas: {
    why: "Analyst interviews expect fluent data cleaning and aggregation.",
    fresh: () => ({ title: "Clean a messy public dataset with pandas: missing values, types, group-by", deliverable: "A notebook with before/after row counts and three aggregations" }),
    check: "Your notebook runs top to bottom and each cleaning step is explained.",
  },
  "data analysis": {
    why: "Analyst roles ask you to turn data into a recommendation.",
    fresh: () => ({ title: "Pick a public dataset, state a question and answer it with a chart and a recommendation", deliverable: "A one-page write-up with two charts" }),
    check: "Someone else can read your write-up and repeat your conclusion.",
  },
  excel: {
    why: "Spreadsheets are still the first tool in many analyst workflows.",
    fresh: () => ({ title: "Build a pivot table dashboard with lookups on a sample sales dataset", deliverable: "An .xlsx file with a pivot and two charts" }),
    check: "Changing the source data updates the pivot after refresh.",
  },
  tableau: {
    why: "Dashboards are how analysts present results.",
    fresh: () => ({ title: "Build a one-page Tableau dashboard with two filters", deliverable: "A public dashboard link" }),
    check: "Both filters change every chart on the page.",
  },
  "machine learning": {
    why: "Data science roles ask you to train, evaluate and explain a model.",
    fresh: () => ({ title: "Train a baseline classifier, report precision and recall and explain one failure", deliverable: "A notebook with the metrics and your explanation" }),
    check: "You can explain why accuracy alone was misleading on your data.",
  },
  java: {
    why: "Java remains the most tested language in campus coding rounds.",
    fresh: () => ({ title: "Implement a small inventory app in Java using collections and exceptions", deliverable: "A repo with unit tests" }),
    check: "Your tests pass with `mvn test` or `gradle test`.",
  },
  "spring boot": {
    why: "Spring Boot is the standard Java backend framework in enterprise drives.",
    fresh: () => ({ title: "Build a Spring Boot REST API with one entity and a repository layer", deliverable: "A repo with a runnable API" }),
    check: "GET and POST work against your running service.",
  },
  "ci/cd": {
    why: "Automated pipelines are expected on professional teams.",
    fresh: (a) => ({ title: a ? `Add a CI workflow that runs tests on every push to "${a}"` : "Add a GitHub Actions workflow that runs tests on every push", deliverable: "A green workflow run link" }),
    check: "A failing test turns the workflow red.",
  },
  html: { why: "Solid HTML semantics are the base of front-end work.", fresh: () => ({ title: "Build an accessible landing page with semantic HTML", deliverable: "A repo and a Lighthouse accessibility score" }), check: "Lighthouse accessibility is 90 or above." },
  css: { why: "Responsive layout is tested in front-end rounds.", fresh: () => ({ title: "Rebuild a layout with flexbox and grid that works at 360px and 1280px", deliverable: "Two screenshots at those widths" }), check: "No horizontal scroll at 360px." },
};

const GENERIC_PLAN = (skill: string): SkillPlan => ({
  why: `${skill} appears in your target role's requirements.`,
  fresh: (a) => ({
    title: a ? `Use ${skill} in a new feature of "${a}"` : `Build a small project that uses ${skill}`,
    deliverable: "A repo or commit link that shows it working, with a short README",
  }),
  check: `You can demo ${skill} working and explain one decision you made.`,
});

const ROLE_SKILLS: Array<{ match: RegExp; skills: string[] }> = [
  { match: /back.?end|server|api/i, skills: ["Node.js", "Express", "SQL", "REST APIs", "MongoDB", "Testing", "Git", "Docker", "System Design"] },
  { match: /front.?end|ui|web design/i, skills: ["HTML", "CSS", "JavaScript", "React", "TypeScript", "Testing", "Git"] },
  { match: /full.?stack/i, skills: ["JavaScript", "TypeScript", "React", "Node.js", "REST APIs", "MongoDB", "SQL", "Git", "Testing"] },
  { match: /data analy|business analy|analyst/i, skills: ["SQL", "Python", "Pandas", "Excel", "Data Analysis", "Tableau"] },
  { match: /data scien|machine learning|ml\b|ai\b/i, skills: ["Python", "Pandas", "Machine Learning", "SQL", "Data Analysis", "Testing"] },
  { match: /java/i, skills: ["Java", "OOP", "Spring Boot", "SQL", "Data Structures", "Testing", "Git"] },
  { match: /software|sde|engineer|developer|programmer/i, skills: ["Data Structures", "OOP", "SQL", "Git", "Testing", "System Design"] },
];
const DEFAULT_ROLE_SKILLS = ["Data Structures", "OOP", "SQL", "Git", "Testing", "System Design"];

export const roleSkills = (role: string): string[] => ROLE_SKILLS.find((r) => r.match.test(role))?.skills ?? DEFAULT_ROLE_SKILLS;

const projectHasSkill = (p: RoadmapContext["projects"][number], skill: string) => p.skills.some((s) => sameSkill(s, skill));

/** Picks the project that already uses the most of the role's skills, so tasks extend real work. */
function anchorProject(ctx: RoadmapContext, wanted: string[]): string | null {
  let best: { title: string; n: number } | null = null;
  for (const p of ctx.projects) {
    const n = wanted.filter((w) => projectHasSkill(p, w)).length;
    if (!best || n > best.n) best = { title: p.title, n };
  }
  return best?.title ?? null;
}

const stateOf = (ctx: RoadmapContext, skill: string): { state: EvidenceState; status: SkillStatus | null } => {
  const held = ctx.skills.find((s) => sameSkill(s.name, skill));
  if (!held) return { state: "no_evidence_yet", status: null };
  return { state: held.status === "self_declared" ? "self_declared" : "has_evidence", status: held.status };
};

const key = (skill: string) => normSkill(skill);

/**
 * Deterministic roadmap built only from the student's saved profile. Gaps first, then one or two
 * "go deeper" tasks anchored on a real project, then drive demand, then the weakest mock topic.
 */
export function buildTemplateRoadmap(ctx: RoadmapContext, max = 7): RoadmapMilestone[] {
  const wanted = roleSkills(ctx.targetRole).map(canonicalLabel);
  const anchor = anchorProject(ctx, wanted);
  const out: RoadmapMilestone[] = [];
  const used = new Set<string>();
  const push = (m: RoadmapMilestone) => {
    if (used.has(m.key) || out.length >= max) return;
    used.add(m.key);
    out.push(m);
  };

  const evidenceFor = (skill: string): string[] => {
    const ids: string[] = [];
    const held = ctx.skills.find((s) => sameSkill(s.name, skill));
    if (held) ids.push(`skill:${normSkill(skill)}`);
    for (const p of ctx.projects) if (projectHasSkill(p, skill)) ids.push(`project:${p.title.toLowerCase()}`);
    if (ctx.driveDemand.some((d) => sameSkill(d.skill, skill))) ids.push(`drive:${normSkill(skill)}`);
    return ids;
  };

  // 1. gaps in the role's skills: no evidence yet, or self-declared with nothing behind it
  for (const skill of wanted) {
    const { state } = stateOf(ctx, skill);
    if (state === "has_evidence") continue;
    const plan = PLANS[normSkill(skill)] ?? GENERIC_PLAN(skill);
    const base =
      state === "self_declared"
        ? `You listed ${skill}, but no project or achievement on your profile shows it yet. That is a gap in evidence, not necessarily in skill.`
        : `Nothing on your profile mentions ${skill} yet. This means no evidence yet, not that you lack the skill.`;
    const demand = ctx.driveDemand.find((d) => sameSkill(d.skill, skill));
    push({
      key: key(skill),
      skill,
      evidenceState: state,
      whyItMatters: `${plan.why} ${base}${demand ? ` It appears in ${demand.drives} of ${demand.total} published drives.` : ""}`,
      evidenceUsed: evidenceFor(skill),
      task: plan.fresh(anchor),
      completionCheck: plan.check,
    });
    if (out.length >= 4) break;
  }

  // 2. go deeper where a project already proves the skill, so nothing generic is assigned
  for (const skill of wanted) {
    const { state } = stateOf(ctx, skill);
    if (state !== "has_evidence") continue;
    const plan = PLANS[normSkill(skill)];
    const project = ctx.projects.find((p) => projectHasSkill(p, skill));
    if (!plan?.deepen || !project) continue;
    push({
      key: `${key(skill)}:deepen`,
      skill,
      evidenceState: "has_evidence",
      whyItMatters: `${skill} is already backed by your project "${project.title}", so the next step is depth, not a basic course. ${plan.why}`,
      evidenceUsed: evidenceFor(skill),
      task: plan.deepen(project.title),
      completionCheck: plan.check,
    });
    if (out.length >= 6) break;
  }

  // 3. skills that published drives ask for and the student has no evidence of
  for (const d of [...ctx.driveDemand].sort((a, b) => b.drives - a.drives)) {
    if (out.length >= max - 1) break;
    const { state } = stateOf(ctx, d.skill);
    if (state === "has_evidence" || used.has(key(d.skill))) continue;
    const plan = PLANS[normSkill(d.skill)] ?? GENERIC_PLAN(d.skill);
    push({
      key: key(d.skill),
      skill: d.skill,
      evidenceState: state,
      whyItMatters: `${d.skill} appears in ${d.drives} of ${d.total} published drives at your college, and your profile has ${state === "self_declared" ? "it listed without evidence" : "no evidence of it yet"}.`,
      evidenceUsed: evidenceFor(d.skill),
      task: plan.fresh(anchor),
      completionCheck: plan.check,
    });
  }

  // 4. weakest topic from the latest mock assessment
  if (ctx.mock?.weakTopics.length && out.length < max) {
    const topic = ctx.mock.weakTopics[0];
    push({
      key: `mock:${key(topic)}`,
      skill: topic,
      evidenceState: stateOf(ctx, topic).state,
      whyItMatters: `Your latest mock assessment (attempt ${ctx.mock.attemptNo}, ${ctx.mock.percent}%) lost the most marks on ${topic}. Practice results guide this plan but never affect drive eligibility.`,
      evidenceUsed: ["mock:latest"],
      task: { title: `Solve 10 ${topic} questions, write down every mistake, then retake a mock`, deliverable: "A mistakes log and a new mock score" },
      completionCheck: `Your ${topic} score improves on the next mock attempt.`,
    });
  }
  if (out.length === 0) {
    out.push({
      key: "portfolio",
      skill: "Portfolio polish",
      evidenceState: "has_evidence",
      whyItMatters: `Your profile already shows evidence for the main ${ctx.targetRole} skills, so the next gain is presenting it clearly.`,
      evidenceUsed: ctx.projects.slice(0, 2).map((p) => `project:${p.title.toLowerCase()}`),
      task: {
        title: anchor ? `Write a README for "${anchor}" with a demo link, architecture sketch and one measured result` : "Write a README with a demo link, architecture sketch and one measured result for your best project",
        deliverable: "A README section a recruiter can read in two minutes",
      },
      completionCheck: "A friend who has not seen the project can explain what it does after reading the README.",
    });
  }
  return out;
}
