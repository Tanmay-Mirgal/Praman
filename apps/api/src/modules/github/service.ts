import { Types } from "mongoose";
import { CI_PATH, TEST_PATH, coherenceFlags, computeConfidence, sha256, type CoherenceFlag } from "@praman/shared";
import { Evidence, Skill, StudentSkill, User } from "../../db/models";
import { append } from "../audit/audit";
import { linkEvidence, observeSkill } from "../skills/stateMachine";
import { AppError } from "../../util/errors";
import { MANIFEST_NAMES, detectFromManifest, detectFromPath, isIgnoredPath } from "./mapping";
import type { OctokitLike } from "./octokit";

const MAX_REPOS = 10;
const MAX_TREE_FILES = 400;
const MAX_MANIFESTS = 5;
const MAX_FILES_PER_SKILL = 3;

export interface RepoResult {
  repo: string;
  accepted: boolean;
  message: string;
  authoredCommits: number;
  skills: string[];
  observed?: string[];
  flags?: string[];
}

interface FileHit {
  path: string;
  blobSha: string;
}

/** Plain-words reason for a per-repo GitHub failure. */
export function describeGithubError(err: unknown): string {
  const status = (err as { status?: number }).status;
  if (status === 409) return "Skipped: this repository is empty (no commits yet).";
  if (status === 403 || status === 429) return "Skipped: GitHub rate limit reached. Try again in a few minutes.";
  if (status === 404) return "Skipped: GitHub could not find this repository.";
  return `Skipped: GitHub could not read this repository${status ? ` (HTTP ${status})` : ""}.`;
}

export async function importRepos(octokit: OctokitLike, userId: string): Promise<{
  repos: RepoResult[];
  skillsLinked: number;
  skillsObserved: number;
  evidenceRows: number;
}> {
  const user = await User.findById(userId);
  if (!user) throw new AppError(404, "not_found", "User not found");
  if (!user.consentAt || user.consentRevokedAt) {
    throw new AppError(403, "consent_required", "Give consent before importing from GitHub");
  }
  if (!user.githubLogin) throw new AppError(400, "no_github", "No GitHub account linked");
  const login = user.githubLogin;

  const catalog = await Skill.find().lean();
  const skillByLabel = new Map(catalog.map((s) => [s.label, s._id as Types.ObjectId]));

  const { data: allRepos } = await octokit.repos.listForUser({
    username: login,
    sort: "pushed",
    direction: "desc",
    per_page: 30,
  });
  const repos = allRepos.filter((r) => !r.archived).slice(0, MAX_REPOS);

  const results: RepoResult[] = [];
  const linkedSkillIds = new Set<string>();
  const observedSkillIds = new Set<string>();
  let evidenceRows = 0;
  // Per-skill evidence aggregate across accepted repos -> confidence
  const agg = new Map<string, { commits: number; files: number; repos: Set<string>; last: number; tests: boolean; ci: boolean; flagSets: CoherenceFlag[][] }>();

  for (const repo of repos) {
    const owner = repo.owner.login;
    const name = repo.name;
    const repoUrl = repo.html_url;
    try {

    // Only commits authored by the student count.
    const { data: commits } = await octokit.repos.listCommits({
      owner,
      repo: name,
      author: login,
      per_page: 100,
    });
    const authored = commits.length;
    if (authored === 0) {
      results.push({
        repo: repoUrl,
        accepted: false,
        message: "Rejected: 0 commits authored by you.",
        authoredCommits: 0,
        skills: [],
      });
      continue;
    }

    const commitDates = commits.map((c) => (c as { commit?: { author?: { date?: string } } }).commit?.author?.date);
    const lastCommit = Math.max(0, ...commitDates.map((d) => (d ? new Date(d).getTime() : 0)));
    const branch = repo.default_branch ?? "main";
    const { data: tree } = await octokit.git.getTree({
      owner,
      repo: name,
      tree_sha: branch,
      recursive: "true",
    });
    const blobs = tree.tree
      .filter((t) => t.type === "blob" && t.path && !isIgnoredPath(t.path))
      .slice(0, MAX_TREE_FILES);

    const hasTests = blobs.some((b) => TEST_PATH.test(b.path!));
    const hasCI = blobs.some((b) => CI_PATH.test(b.path!));
    const flags = coherenceFlags({ commitDates, fileCount: blobs.length, commitCount: authored });

    // label -> files that evidence it
    const hits = new Map<string, FileHit[]>();
    const addHit = (label: string, f: FileHit) => {
      const list = hits.get(label) ?? [];
      if (!list.some((x) => x.path === f.path)) list.push(f);
      hits.set(label, list);
    };

    for (const b of blobs) {
      const hit = { path: b.path!, blobSha: b.sha ?? "" };
      for (const label of detectFromPath(b.path!)) addHit(label, hit);
    }

    const manifests = blobs
      .filter((b) => MANIFEST_NAMES.includes(b.path!.split("/").pop() ?? ""))
      .slice(0, MAX_MANIFESTS);
    for (const m of manifests) {
      try {
        const { data } = await octokit.repos.getContent({ owner, repo: name, path: m.path!, ref: branch });
        if (!Array.isArray(data) && data.type === "file" && "content" in data) {
          const text = Buffer.from(data.content, "base64").toString("utf8");
          for (const label of detectFromManifest(m.path!, text)) {
            addHit(label, { path: m.path!, blobSha: m.sha ?? "" });
          }
        }
      } catch {
        /* unreadable manifest: skip */
      }
    }

    const repoSkills: string[] = [];
    for (const [label, files] of hits) {
      const skillId = skillByLabel.get(label);
      if (!skillId) continue; // not in catalog
      const ss = await linkEvidence(new Types.ObjectId(userId), skillId);
      linkedSkillIds.add(String(skillId));
      repoSkills.push(label);
      const a = agg.get(String(skillId)) ?? { commits: 0, files: 0, repos: new Set<string>(), last: 0, tests: false, ci: false, flagSets: [] };
      a.commits += authored;
      a.files += files.length;
      a.repos.add(repoUrl);
      a.last = Math.max(a.last, lastCommit);
      a.tests ||= hasTests;
      a.ci ||= hasCI;
      a.flagSets.push(flags);
      agg.set(String(skillId), a);

      for (const f of files.slice(0, MAX_FILES_PER_SKILL)) {
        // Latest commit authored by the student that touched this file.
        const { data: fileCommits } = await octokit.repos.listCommits({
          owner,
          repo: name,
          path: f.path,
          author: login,
          per_page: 1,
        });
        const sha = fileCommits[0]?.sha;
        if (!sha) continue;
        await Evidence.updateOne(
          { studentSkillId: ss._id, repoUrl, filePath: f.path },
          {
            $set: {
              userId: new Types.ObjectId(userId),
              type: "github_file",
              commitSha: sha,
              contentHash: sha256(`${f.path}:${f.blobSha}`),
              authoredCommitCount: authored,
            },
          },
          { upsert: true },
        );
        evidenceRows++;
      }
    }

    // Observed: GitHub reports a catalog language in this repo, but no authored file evidence exists for it.
    const observed: string[] = [];
    try {
      const { data: langs } = await octokit.repos.listLanguages({ owner, repo: name });
      for (const lang of Object.keys(langs ?? {})) {
        const skillId = skillByLabel.get(lang);
        if (!skillId || hits.has(lang) || linkedSkillIds.has(String(skillId))) continue;
        await observeSkill(new Types.ObjectId(userId), skillId);
        observedSkillIds.add(String(skillId));
        observed.push(lang);
      }
    } catch {
      /* languages are optional context: ignore failures */
    }

    results.push({
      repo: repoUrl,
      accepted: true,
      message: `Accepted: ${authored} commit(s) authored by you.`,
      authoredCommits: authored,
      skills: repoSkills,
      observed,
      flags: flags.map((f) => f.label),
    });
    } catch (err) {
      // One unreadable repo (empty, blocked, rate limited) must never fail the whole import.
      results.push({ repo: repoUrl, accepted: false, message: describeGithubError(err), authoredCommits: 0, skills: [] });
    }
  }

  // Confidence per linked skill. A flag only counts when EVERY evidencing repo shows it.
  for (const [skillId, a] of agg) {
    const common = a.flagSets[0]?.filter((f) => a.flagSets.every((set) => set.some((x) => x.code === f.code))) ?? [];
    const c = computeConfidence({
      authoredCommits: a.commits,
      evidenceFiles: a.files,
      repoCount: a.repos.size,
      lastCommitAt: a.last ? new Date(a.last) : null,
      hasTests: a.tests,
      hasCI: a.ci,
      flags: common,
    });
    await StudentSkill.updateOne(
      { userId: new Types.ObjectId(userId), skillId: new Types.ObjectId(skillId) },
      { $set: { confidence: c.score, confidenceFactors: c.factors, coherenceFlags: c.flags } },
    );
  }

  // Counts only: never code content.
  await append(userId, "github.import", {
    reposScanned: repos.length,
    reposAccepted: results.filter((r) => r.accepted).length,
    reposRejected: results.filter((r) => !r.accepted).length,
    skillsLinked: linkedSkillIds.size,
    skillsObserved: observedSkillIds.size,
    evidenceRows,
  });
  return { repos: results, skillsLinked: linkedSkillIds.size, skillsObserved: observedSkillIds.size, evidenceRows };
}

export async function countUserSkills(userId: string) {
  return StudentSkill.countDocuments({ userId: new Types.ObjectId(userId) });
}
