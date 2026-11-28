import { Router } from "express";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError } from "../../util/errors";
import { decrypt } from "../../util/crypto";
import { makeOctokit } from "./octokit";
import { importRepos } from "./service";

export const githubRouter = Router();
githubRouter.use(requireAuth, requireRole("student"));

githubRouter.post("/import", async (req, res) => {
  const enc = req.user!.ghToken;
  if (!enc) throw new AppError(400, "github_not_connected", "Sign in with GitHub to import repos");
  // Token is decrypted only for this request and never stored.
  const octokit = makeOctokit(decrypt(enc));
  res.json(await importRepos(octokit, req.user!.id));
});
