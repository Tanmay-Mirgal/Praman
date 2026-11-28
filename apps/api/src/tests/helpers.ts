import { vi } from "vitest";
import { Types } from "mongoose";
import { signSession } from "../middleware/auth";
import { encrypt } from "../util/crypto";
import type { OctokitLike } from "../modules/github/octokit";

export function studentCookie(user: { id: string; tenantId: string; name: string }, withToken = true): string {
  const token = signSession({
    id: user.id,
    tenantId: user.tenantId,
    role: "student",
    name: user.name,
    ghToken: withToken ? encrypt("test-token") : undefined,
  });
  return `praman_session=${token}`;
}

export const oid = () => new Types.ObjectId();

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");

export const SAMPLE_CODE = [
  "import express from 'express';",
  "const app = express();",
  "app.get('/health', (req, res) => {",
  "  if (!req.query.x) { return res.json({ ok: true }); }",
  "  return res.status(400).json({ ok: false });",
  "});",
  "export default app;",
].join("\n");

/** Fake Octokit: one forked repo (0 authored commits) and one real repo. No network. */
export function mockOctokit(login: string): OctokitLike {
  const repo = (name: string) => ({
    name,
    owner: { login },
    html_url: `https://github.com/${login}/${name}`,
    archived: false,
    default_branch: "main",
  });
  const mock = {
    repos: {
      listForUser: vi.fn(async () => ({ data: [repo("empty-repo"), repo("forked-lib"), repo("my-api")] })),
      listCommits: vi.fn(async (p: { repo: string; path?: string }) => {
        // GitHub answers 409 "Git Repository is empty" for repos without commits.
        if (p.repo === "empty-repo") throw Object.assign(new Error("Git Repository is empty."), { status: 409 });
        if (p.repo === "forked-lib") return { data: [] };
        const when = (days: number) => ({ author: { date: new Date(Date.now() - days * 86400000).toISOString() } });
        if (p.path) return { data: [{ sha: "a".repeat(40), commit: when(3) }] };
        return { data: [{ sha: "a".repeat(40), commit: when(3) }, { sha: "b".repeat(40), commit: when(20) }] };
      }),
      listLanguages: vi.fn(async () => ({ data: { TypeScript: 9000, Python: 1200, Shell: 80 } })),
      getContent: vi.fn(async (p: { path: string }) => ({
        data: {
          type: "file",
          content: b64(
            p.path === "package.json"
              ? JSON.stringify({ dependencies: { express: "^4", mongoose: "^8" } })
              : SAMPLE_CODE,
          ),
        },
      })),
    },
    git: {
      getTree: vi.fn(async () => ({
        data: {
          tree: [
            { type: "blob", path: "src/index.ts", sha: "s1" },
            { type: "blob", path: "package.json", sha: "s2" },
            { type: "blob", path: "node_modules/x/index.js", sha: "s3" },
          ],
        },
      })),
    },
  };
  return mock as unknown as OctokitLike;
}
