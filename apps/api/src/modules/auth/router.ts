import { Router, type Request, type Response } from "express";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile } from "node:fs/promises";
import { Octokit } from "@octokit/rest";
import { loginSchema, registerSchema } from "@praman/shared";
import { config } from "../../config";
import { Tenant, User } from "../../db/models";
import { runWithTenant } from "../../db/context";
import { tenantIdOf, unscoped } from "../../db/tenantPlugin";
import { COOKIE_NAME, readSession, requireAuth, setSessionCookie } from "../../middleware/auth";
import { AppError, parseObjectId, unauthorized } from "../../util/errors";
import { encrypt } from "../../util/crypto";
import { append } from "../audit/audit";

export const authRouter = Router();

const GENERIC_LOGIN_ERROR = "Invalid email or password";
const ACTIVE_ROLES = ["student", "officer"];

authRouter.get("/colleges", async (_req, res) => {
  const tenants = await Tenant.find().sort({ name: 1 }).lean();
  res.json({ colleges: tenants.map((t) => ({ id: t._id, name: t.name })) });
});

authRouter.post("/login", async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  // Explicit unscoped lookup: tenant is unknown until the user is found.
  const user = await unscoped(User.findOne({ email: email.toLowerCase() }));
  if (!user || !user.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
    throw unauthorized(GENERIC_LOGIN_ERROR);
  }
  if (!ACTIVE_ROLES.includes(user.role)) {
    throw new AppError(403, "role_retired", "This account type no longer exists. Ask your Placement Officer for access.");
  }
  setSessionCookie(res, { id: String(user._id), tenantId: tenantIdOf(user), role: user.role as "student" | "officer", name: user.name });
  res.json({ user: { id: user._id, name: user.name, role: user.role } });
});

// Students create their own account and pick their college. Officers are provisioned by the college.
authRouter.post("/register", async (req, res) => {
  const body = registerSchema.parse(req.body);
  const tenant = await Tenant.findById(parseObjectId(body.tenantId, "College"));
  if (!tenant) throw new AppError(404, "not_found", "College not found");
  const email = body.email.toLowerCase();
  if (await unscoped(User.findOne({ email }))) throw new AppError(409, "email_taken", "An account with this email already exists");
  const passwordHash = await bcrypt.hash(body.password, 10);
  const user = await runWithTenant(String(tenant._id), async () => {
    const u = await User.create({ role: "student", name: body.name, email, collegeEmail: email, passwordHash });
    await append(String(u._id), "user.created", { via: "register" });
    return u;
  });
  setSessionCookie(res, { id: String(user._id), tenantId: String(tenant._id), role: "student", name: user.name });
  res.status(201).json({ user: { id: user._id, name: user.name, role: "student" } });
});

authRouter.get("/me", requireAuth, async (req, res) => {
  const claims = req.user!;
  const [user, tenant] = await Promise.all([User.findById(claims.id).lean(), Tenant.findById(claims.tenantId).lean()]);
  if (!user) throw unauthorized();
  res.json({
    user: {
      id: user._id,
      name: user.name,
      role: user.role,
      email: user.email,
      githubLogin: user.githubLogin,
      consentAt: user.consentAt,
      consentRevokedAt: user.consentRevokedAt,
      githubConnected: Boolean(claims.ghToken),
      onboardingDone: Boolean(user.onboardingDone),
    },
    tenant: tenant ? { id: tenant._id, name: tenant.name } : null,
  });
});

authRouter.post("/logout", (_req, res) => {
  res.clearCookie(COOKIE_NAME);
  res.json({ ok: true });
});

// ---- GitHub OAuth (authorization-code flow, no scopes => public read-only) ----
// Signed-in students use it to connect their account. Signed-out visitors can also sign in with it.

const STATE_COOKIE = "praman_oauth_state";

authRouter.get("/github", (_req, res) => {
  if (!config.githubClientId) throw new AppError(503, "github_not_configured", "GitHub OAuth is not configured on this server");
  const state = randomBytes(16).toString("hex");
  res.cookie(STATE_COOKIE, state, { httpOnly: true, sameSite: "lax", maxAge: 10 * 60 * 1000 });
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", config.githubClientId);
  url.searchParams.set("redirect_uri", config.githubCallbackUrl);
  url.searchParams.set("state", state);
  res.redirect(url.toString());
});

const githubCallback = async (req: Request, res: Response) => {
  const { code, state } = req.query as { code?: string; state?: string };
  const cookies = req.cookies as Record<string, string> | undefined;
  if (!code || !state || state !== cookies?.[STATE_COOKIE]) {
    throw new AppError(400, "bad_oauth_state", "Invalid OAuth state");
  }
  res.clearCookie(STATE_COOKIE);

  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: config.githubClientId,
      client_secret: config.githubClientSecret,
      code,
      redirect_uri: config.githubCallbackUrl,
    }),
  });
  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  if (!tokenJson.access_token) throw new AppError(400, "github_token_failed", "GitHub login failed");
  const accessToken = tokenJson.access_token;

  const gh = new Octokit({ auth: accessToken });
  const { data: ghUser } = await gh.users.getAuthenticated();

  const existing = readSession(req);
  if (existing?.role === "student") {
    // Connect GitHub to the signed-in student.
    const owner = await unscoped(User.findOne({ githubId: ghUser.id }));
    if (owner && String(owner._id) !== existing.id) {
      res.redirect(`${config.webOrigin}/onboarding?step=4&github=taken`);
      return;
    }
    await runWithTenant(existing.tenantId, async () => {
      await User.updateOne({ _id: existing.id }, { $set: { githubLogin: ghUser.login, githubId: ghUser.id } });
      await append(existing.id, "github.connected", { githubLogin: ghUser.login });
    });
    setSessionCookie(res, {
      id: existing.id,
      tenantId: existing.tenantId,
      role: existing.role,
      name: existing.name,
      ghToken: encrypt(accessToken),
    });
    res.redirect(`${config.webOrigin}/onboarding?step=4&github=connected`);
    return;
  }

  let user = await unscoped(User.findOne({ githubId: ghUser.id }));
  if (!user) {
    const tenantA = await Tenant.findOne().sort({ name: 1 });
    if (!tenantA) throw new AppError(500, "not_seeded", "No college exists yet. Run `npm run seed` first");
    user = await runWithTenant(String(tenantA._id), async () => {
      const created = await User.create({
        role: "student",
        name: ghUser.name ?? ghUser.login,
        githubLogin: ghUser.login,
        githubId: ghUser.id,
      });
      await append(String(created._id), "user.created", { via: "github", githubLogin: ghUser.login });
      return created;
    });
  }
  if (!ACTIVE_ROLES.includes(user.role)) throw new AppError(403, "role_retired", "This account type no longer exists");
  setSessionCookie(res, {
    id: String(user._id),
    tenantId: tenantIdOf(user),
    role: user.role as "student" | "officer",
    name: user.name,
    ghToken: encrypt(accessToken),
  });
  res.redirect(`${config.webOrigin}/student`);
};

// A GitHub failure must never leave the student on a raw JSON error page: log it and send them back to the wizard.
authRouter.get("/github/callback", async (req, res) => {
  try {
    await githubCallback(req, res);
  } catch (e) {
    const detail = e instanceof Error ? (e.stack ?? e.message) : String(e);
    console.error("[github-callback]", detail);
    if (!config.isProd) void appendFile(existsSync(".cache") ? ".cache/github-callback-errors.log" : "../../.cache/github-callback-errors.log", `${new Date().toISOString()} ${detail}
`).catch(() => undefined);
    if (res.headersSent) return;
    const code = e instanceof AppError ? e.code : "failed";
    res.redirect(`${config.webOrigin}/onboarding?step=4&github=error&reason=${encodeURIComponent(code)}`);
  }
});
