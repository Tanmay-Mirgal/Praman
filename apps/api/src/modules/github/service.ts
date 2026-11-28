import { SKILL_CATALOG, canonicalLabel, normSkill } from "@praman/shared";
import { AppError } from "../../util/errors";
import type { OctokitLike } from "./octokit";

export interface RepoRef {
  owner: string;
  repo: string;
}

/** Accepts "owner/repo" or any github.com URL that points at a repository. */
export function parseRepoRef(input: string): RepoRef | null {
  const s = input.trim();
  const url = s.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?(?:[/?#].*)?$/i);
  if (url) return { owner: url[1], repo: url[2] };
  const short = s.match(/^([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)$/);
  if (short && !s.includes("://")) return { owner: short[1], repo: short[2].replace(/\.git$/i, "") };
  return null;
}

export const isGithubUrl = (s: string): boolean => /^(?:https?:\/\/)?(?:www\.)?github\.com\//i.test(s.trim());

/** The only metadata the picker needs. */
export interface RepoSummary {
  id: number;
  name: string;
  fullName: string;
  description: string | null;
  language: string | null;
  url: string;
  pushedAt: string | null;
}

interface RawRepo {
  id: number;
  name: string;
  full_name: string;
  description?: string | null;
  language?: string | null;
  html_url: string;
  pushed_at?: string | null;
  fork?: boolean;
  owner?: { login?: string } | null;
}

const summarise = (r: RawRepo): RepoSummary => ({
  id: r.id,
  name: r.name,
  fullName: r.full_name,
  description: r.description ?? null,
  language: r.language ?? null,
  url: r.html_url,
  pushedAt: r.pushed_at ?? null,
});

const PER_PAGE = 30;

/**
 * One page of repositories owned by the connected account. Forks are dropped using GitHub's own `fork`
 * field and ownership is re-checked, so the picker can never offer a fork or someone else's repo.
 */
export async function listOwnedRepos(octokit: OctokitLike, login: string, page: number) {
  const res = await octokit.repos.listForAuthenticatedUser({
    affiliation: "owner",
    sort: "updated",
    per_page: PER_PAGE,
    page,
  });
  const raw = res.data as unknown as RawRepo[];
  const repos = raw.filter((r) => r.fork === false && r.owner?.login?.toLowerCase() === login.toLowerCase()).map(summarise);
  return { repos, page, hasMore: raw.length >= PER_PAGE };
}

export interface AnalysedRepo {
  fullName: string;
  url: string;
  description: string | null;
  language: string | null;
  languages: string[];
  dependencies: string[];
  topics: string[];
  stars: number;
  pushedAt: Date | null;
  detectedSkills: string[];
}

/** Dependency names we can map to a catalog skill. Detection only suggests; it never verifies. */
const DEP_SKILLS: Record<string, string> = {
  express: "Express", react: "React", next: "Next.js", vue: "Vue", "@angular/core": "Angular", mongoose: "MongoDB", mongodb: "MongoDB",
  pg: "PostgreSQL", mysql: "MySQL", mysql2: "MySQL", redis: "Redis", ioredis: "Redis", sqlite3: "SQLite", "better-sqlite3": "SQLite",
  typescript: "TypeScript", jest: "Testing", vitest: "Testing", mocha: "Testing", pytest: "Testing", tailwindcss: "Tailwind CSS",
  django: "Django", flask: "Flask", fastapi: "FastAPI", pandas: "Pandas", tensorflow: "TensorFlow", torch: "PyTorch", "spring-boot": "Spring Boot",
};

/**
 * Validates a repository against the connected account, independent of whatever the client says,
 * and only then reads its contents. Throws a typed error for forks, foreign repos and missing repos.
 */
export async function validateAndAnalyse(octokit: OctokitLike, login: string, ref: RepoRef): Promise<AnalysedRepo> {
  let data: RawRepo & { topics?: string[]; stargazers_count?: number };
  try {
    data = (await octokit.repos.get({ owner: ref.owner, repo: ref.repo })).data as unknown as typeof data;
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 404) throw new AppError(404, "repo_not_found", `${ref.owner}/${ref.repo} was not found or is private`);
    throw new AppError(502, "github_unavailable", "GitHub could not be reached. You can still add this project manually.");
  }
  if (data.owner?.login?.toLowerCase() !== login.toLowerCase()) {
    throw new AppError(403, "repo_not_owned", `${data.full_name} belongs to ${data.owner?.login ?? "someone else"}, not to your connected GitHub account`);
  }
  if (data.fork !== false) {
    throw new AppError(422, "repo_is_fork", `${data.full_name} is a fork. Only repositories you created can be added`);
  }

  // Contents are read only now that the selection is validated and confirmed.
  const owner = data.owner.login;
  const repo = data.name;
  let languages: string[] = [];
  try {
    const l = (await octokit.repos.listLanguages({ owner, repo })).data as Record<string, number>;
    languages = Object.entries(l).sort((a, b) => b[1] - a[1]).map(([k]) => k).slice(0, 6);
  } catch {
    /* optional */
  }
  const deps = new Set<string>();
  for (const file of ["package.json", "requirements.txt"]) {
    try {
      const res = (await octokit.repos.getContent({ owner, repo, path: file })).data as unknown as { content?: string };
      const text = Buffer.from(res.content ?? "", "base64").toString("utf8");
      if (file === "package.json") {
        const j = JSON.parse(text) as { dependencies?: object; devDependencies?: object };
        for (const k of Object.keys({ ...j.dependencies, ...j.devDependencies })) deps.add(k);
      } else {
        for (const line of text.split("\n")) {
          const name = line.split(/[=<>~![;#\s]/)[0]?.trim().toLowerCase();
          if (name) deps.add(name);
        }
      }
    } catch {
      /* file missing or unreadable */
    }
  }
  const detected = new Set<string>();
  for (const l of languages) {
    const label = canonicalLabel(l);
    if (SKILL_CATALOG.some((c) => normSkill(c.label) === normSkill(label))) detected.add(label);
  }
  for (const d of deps) if (DEP_SKILLS[d.toLowerCase()]) detected.add(DEP_SKILLS[d.toLowerCase()]);

  return {
    fullName: data.full_name,
    url: data.html_url,
    description: data.description ?? null,
    language: data.language ?? null,
    languages,
    dependencies: [...deps].slice(0, 40),
    topics: data.topics ?? [],
    stars: data.stargazers_count ?? 0,
    pushedAt: data.pushed_at ? new Date(data.pushed_at) : null,
    detectedSkills: [...detected],
  };
}
