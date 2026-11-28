import { Router } from "express";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { Octokit } from "@octokit/rest";
import { loginSchema } from "@praman/shared";
import { config } from "../../config";
import { Tenant, User } from "../../db/models";
import { runWithTenant } from "../../db/context";
import { tenantIdOf, unscoped } from "../../db/tenantPlugin";
import { COOKIE_NAME, requireAuth, setSessionCookie } from "../../middleware/auth";
import { AppError, unauthorized } from "../../util/errors";
import { encrypt } from "../../util/crypto";
import { append } from "../audit/audit";

export const authRouter = Router();

const GENERIC_LOGIN_ERROR = "Invalid email or password";

authRouter.post("/login", async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  // Explicit unscoped lookup: tenant is unknown until the user is found.
  const user = await unscoped(User.findOne({ email: email.toLowerCase() }));
  if (!user || !user.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
    throw unauthorized(GENERIC_LOGIN_ERROR);
  }
  setSessionCookie(res, {
    id: String(user._id),
    tenantId: tenantIdOf(user),
    role: user.role,
    name: user.name,
  });
  res.json({ user: { id: user._id, name: user.name, role: user.role } });
});

authRouter.get("/me", requireAuth, async (req, res) => {
  const claims = req.user!;
  const [user, tenant] = await Promise.all([
    User.findById(claims.id).lean(),
    Tenant.findById(claims.tenantId).lean(),
  ]);
  if (!user) throw unauthorized();
  res.json({
    user: {
      id: user._id,
      name: user.name,
      role: user.role,
      email: user.email,
      githubLogin: user.githubLogin,
      branch: user.branch,
      consentAt: user.consentAt,
      consentRevokedAt: user.consentRevokedAt,
      githubConnected: Boolean(claims.ghToken),
      targetRoleId: user.targetRoleId ?? null,
    },
    tenant: tenant ? { id: tenant._id, name: tenant.name } : null,
  });
});

authRouter.post("/logout", (_req, res) => {
  res.clearCookie(COOKIE_NAME);
  res.json({ ok: true });
});

// ---- GitHub OAuth (authorization-code flow, no scopes => public read-only) ----

const STATE_COOKIE = "praman_oauth_state";

authRouter.get("/github", (_req, res) => {
  if (!config.githubClientId) throw new AppError(503, "github_not_configured", "GitHub OAuth is not configured");
  const state = randomBytes(16).toString("hex");
  res.cookie(STATE_COOKIE, state, { httpOnly: true, sameSite: "lax", maxAge: 10 * 60 * 1000 });
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", config.githubClientId);
  url.searchParams.set("redirect_uri", config.githubCallbackUrl);
  url.searchParams.set("state", state);
  res.redirect(url.toString());
});

authRouter.get("/github/callback", async (req, res) => {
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

  let user = await unscoped(User.findOne({ githubId: ghUser.id }));
  if (!user) {
    // First GitHub login creates a student in tenant A.
    const tenantA = await Tenant.findOne({ name: "Demo College A" });
    if (!tenantA) throw new AppError(500, "not_seeded", "Run `npm run seed` first");
    const tenantId = String(tenantA._id);
    user = await runWithTenant(tenantId, async () => {
      const created = await User.create({
        role: "student",
        name: ghUser.name ?? ghUser.login,
        githubLogin: ghUser.login,
        githubId: ghUser.id,
        isSynthetic: false,
      });
      await append(String(created._id), "user.created", { via: "github", githubLogin: ghUser.login });
      return created;
    });
  }

  setSessionCookie(res, {
    id: String(user._id),
    tenantId: tenantIdOf(user),
    role: user.role,
    name: user.name,
    ghToken: encrypt(accessToken),
  });
  res.redirect(`${config.webOrigin}/student`);
});
