import { vi } from "vitest";
import request from "supertest";
import PDFDocument from "pdfkit";
import { setGithubTokenResolver } from "../modules/github/token";
import type { OctokitLike } from "../modules/github/octokit";
import type { createApp } from "../app";

type App = ReturnType<typeof createApp>;

// userId -> GitHub token. The resolver is installed once; a student with `github` set looks connected to the API.
const githubTokens = new Map<string, string>();
let resolverInstalled = false;

/** Registers a student through the real endpoint and returns a cookie header (optionally with a GitHub token). */
export async function newStudent(app: App, tenantId: string, name: string, opts: { github?: string } = {}) {
  const email = `${name.toLowerCase().replace(/\s+/g, ".")}.${Math.random().toString(36).slice(2, 7)}@test.edu`;
  const res = await request(app).post("/api/auth/register").send({ name, email, password: "password123", tenantId });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  const id = String(res.body.user.id);
  const cookie = (res.headers["set-cookie"] as unknown as string[])[0].split(";")[0];
  if (opts.github) {
    const { User } = await import("../db/models");
    const { runWithTenant } = await import("../db/context");
    await runWithTenant(tenantId, async () => {
      await User.updateOne({ _id: id }, { $set: { githubLogin: opts.github, githubId: Math.floor(Math.random() * 1e9) } });
    });
    githubTokens.set(id, "test-token");
    if (!resolverInstalled) {
      resolverInstalled = true;
      setGithubTokenResolver(async (req) => githubTokens.get(req.user!.id) ?? null);
    }
  }
  const as = {
    id,
    cookie,
    get: (url: string) => request(app).get(url).set("Cookie", cookie),
    post: (url: string) => request(app).post(url).set("Cookie", cookie),
    put: (url: string) => request(app).put(url).set("Cookie", cookie),
    patch: (url: string) => request(app).patch(url).set("Cookie", cookie),
    del: (url: string) => request(app).delete(url).set("Cookie", cookie),
  };
  return as;
}

export async function loginAgent(app: App, email: string, password = "demo1234") {
  const agent = request.agent(app);
  const r = await agent.post("/api/auth/login").send({ email, password });
  if (r.status !== 200) throw new Error(`login failed ${r.status}`);
  return agent;
}

export function makePdf(lines: string[]): Promise<Buffer> {
  return new Promise((resolve) => {
    const doc = new PDFDocument();
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    for (const l of lines) doc.fontSize(11).text(l);
    doc.end();
  });
}

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");

interface RepoSpec { name: string; owner?: string; fork?: boolean; language?: string; description?: string }

/** Fake Octokit. No network. `get` answers per repo so forks and foreign repos can be tested through both entry points. */
export function mockOctokit(login: string, repos: RepoSpec[]): OctokitLike {
  const raw = (r: RepoSpec) => ({
    id: Math.abs(hash(r.name)),
    name: r.name,
    full_name: `${r.owner ?? login}/${r.name}`,
    description: r.description ?? `${r.name} description`,
    language: r.language ?? "TypeScript",
    html_url: `https://github.com/${r.owner ?? login}/${r.name}`,
    pushed_at: "2025-01-01T00:00:00Z",
    fork: r.fork ?? false,
    owner: { login: r.owner ?? login },
    topics: [],
    stargazers_count: 1,
  });
  const find = (name: string) => repos.find((r) => r.name === name);
  const mock = {
    repos: {
      listForAuthenticatedUser: vi.fn(async (p: { page?: number }) => ({ data: (p.page ?? 1) === 1 ? repos.map(raw) : [] })),
      get: vi.fn(async (p: { owner: string; repo: string }) => {
        const r = find(p.repo);
        if (!r || (r.owner ?? login).toLowerCase() !== p.owner.toLowerCase()) throw Object.assign(new Error("Not Found"), { status: 404 });
        return { data: raw(r) };
      }),
      listLanguages: vi.fn(async () => ({ data: { TypeScript: 9000, Python: 1200 } })),
      getContent: vi.fn(async (p: { path: string }) => {
        if (p.path !== "package.json") throw Object.assign(new Error("Not Found"), { status: 404 });
        return { data: { content: b64(JSON.stringify({ dependencies: { express: "^4", mongoose: "^8" } })) } };
      }),
    },
  };
  return mock as unknown as OctokitLike;
}

function hash(s: string) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0;
  return h;
}
