import { Router, type Request } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { User } from "../../db/models";
import { AppError, notFound } from "../../util/errors";
import { append } from "../audit/audit";
import { ensureProfile } from "../profile/service";
import { makeOctokit } from "./octokit";
import { githubIdentity } from "./token";
import { listOwnedRepos, parseRepoRef, validateAndAnalyse } from "./service";

export const githubRouter = Router();
githubRouter.use(requireAuth, requireRole("student"));

async function connection(req: Request) {
  const user = await User.findById(req.user!.id).lean();
  if (!user) throw notFound("User");
  const identity = await githubIdentity(req);
  if (!identity) {
    throw new AppError(400, "github_not_connected", "Connect your GitHub account first. You can also skip this and add projects manually");
  }
  if (!user.consentAt || user.consentRevokedAt) {
    throw new AppError(403, "consent_required", "Allow Praman to read the repositories you select before connecting GitHub");
  }
  return { login: identity.login, octokit: makeOctokit(identity.token) };
}

githubRouter.get("/status", async (req, res) => {
  const user = await User.findById(req.user!.id).lean();
  const identity = await githubIdentity(req);
  res.json({
    configured: Boolean(process.env.GITHUB_CLIENT_ID),
    connected: Boolean(identity),
    login: identity?.login ?? null,
    consent: Boolean(user?.consentAt && !user.consentRevokedAt),
  });
});

// Metadata only: name, description and primary language. Nothing is selected and nothing is read from inside a repo.
githubRouter.get("/repos", async (req, res) => {
  const page = z.coerce.number().int().min(1).max(50).default(1).parse(req.query.page);
  const { login, octokit } = await connection(req);
  try {
    res.json(await listOwnedRepos(octokit, login, page));
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError(502, "github_unavailable", "GitHub could not be reached. You can add projects manually instead.");
  }
});

const selectSchema = z.object({
  repos: z.array(z.string().min(3).max(300)).min(1).max(10),
  attachToProjectId: z.string().optional(),
});

// Only repositories the student explicitly confirms are validated server-side and then analysed.
githubRouter.post("/select", async (req, res) => {
  const { repos, attachToProjectId } = selectSchema.parse(req.body);
  if (attachToProjectId && repos.length !== 1) throw new AppError(400, "attach_one", "Attach exactly one repository to a project");
  const { login, octokit } = await connection(req);
  const profile = await ensureProfile(req.user!.id);

  const target = attachToProjectId ? profile.projects.id(attachToProjectId) : null;
  if (attachToProjectId && !target) throw notFound("Project");

  const added: string[] = [];
  const skipped: string[] = [];
  for (const input of repos) {
    const ref = parseRepoRef(input);
    if (!ref) throw new AppError(400, "bad_repo_url", `"${input}" is not a GitHub repository (use owner/repo or a github.com link)`);
    const analysed = await validateAndAnalyse(octokit, login, ref);
    if (profile.projects.some((p) => p.repo?.fullName.toLowerCase() === analysed.fullName.toLowerCase())) {
      skipped.push(analysed.fullName);
      continue;
    }
    const repo = { ...analysed, importedAt: new Date() };
    if (target) {
      if (target.repo) throw new AppError(409, "project_has_repo", "That project already has a repository attached");
      target.set("repo", repo);
      target.link = analysed.url;
    } else {
      profile.projects.push({
        title: analysed.fullName.split("/")[1],
        description: analysed.description ?? "",
        contribution: "",
        skills: [],
        link: analysed.url,
        origin: "github",
        repo,
      });
    }
    added.push(analysed.fullName);
  }
  await profile.save();
  await append(req.user!.id, "github.repos_selected", { repos: added });
  res.status(201).json({ added, skipped });
});

// Removing a repository removes the analysis. A project that only existed because of the repo is removed with it.
githubRouter.delete("/projects/:id/repo", async (req, res) => {
  const profile = await ensureProfile(req.user!.id);
  const project = profile.projects.id(req.params.id);
  if (!project) throw notFound("Project");
  const removed = project.repo?.fullName;
  if (project.origin === "github") profile.projects.pull(project._id);
  else {
    project.set("repo", undefined);
    if (/github\.com/i.test(project.link ?? "")) project.link = "";
  }
  await profile.save();
  await append(req.user!.id, "github.repo_removed", { repo: removed ?? null });
  res.json({ ok: true });
});

