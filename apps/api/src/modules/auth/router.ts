import { Router } from "express";
import bcrypt from "bcryptjs";
import { fromNodeHeaders } from "better-auth/node";
import { isAPIError } from "better-auth/api";
import { loginSchema, registerSchema } from "@praman/shared";
import { Tenant, User } from "../../db/models";
import { runWithTenant } from "../../db/context";
import { unscoped } from "../../db/tenantPlugin";
import { config } from "../../config";
import { readSession, requireAuth } from "../../middleware/auth";
import { AppError, parseObjectId, unauthorized } from "../../util/errors";
import { append } from "../audit/audit";
import { githubToken } from "../github/token";
import { authBaseUrl, getAuth, githubLoginConfigured } from "./betterAuth";
import { forwardCookies } from "./cookies";
import { setCredential } from "./identity";

export const authRouter = Router();

const GENERIC_LOGIN_ERROR = "Invalid email or password";
const LEGACY_COOKIE = "praman_session"; // the old JWT session; ignored now, expired on logout

authRouter.get("/colleges", async (_req, res) => {
  const tenants = await Tenant.find().sort({ name: 1 }).lean();
  res.json({ colleges: tenants.map((t) => ({ id: t._id, name: t.name })) });
});

authRouter.post("/login", async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  try {
    const out = await getAuth().api.signInEmail({ body: { email, password }, returnHeaders: true });
    forwardCookies(out, res);
    const user = await unscoped(User.findById(out.response.user.id).lean());
    res.json({ user: { id: user!._id, name: user!.name, role: user!.role } });
  } catch (e) {
    // The session hook only runs after the password was verified, so this message cannot reveal which emails exist.
    if (isAPIError(e) && e.body?.message === "role_retired") {
      throw new AppError(403, "role_retired", "This account type no longer exists. Ask your Placement Officer for access.");
    }
    throw unauthorized(GENERIC_LOGIN_ERROR);
  }
});

// Students create their own account and pick their college. Officers are provisioned by the college.
authRouter.post("/register", async (req, res) => {
  const body = registerSchema.parse(req.body);
  const tenant = await Tenant.findById(parseObjectId(body.tenantId, "College"));
  if (!tenant) throw new AppError(404, "not_found", "College not found");
  const email = body.email.toLowerCase();
  if (email.endsWith("@users.noreply.github.com")) throw new AppError(400, "bad_request", "Use your college email address");
  if (await unscoped(User.findOne({ email }))) throw new AppError(409, "email_taken", "An account with this email already exists");
  const user = await runWithTenant(String(tenant._id), async () => {
    const u = await User.create({ role: "student", name: body.name, email, collegeEmail: email });
    await append(String(u._id), "user.created", { via: "register" });
    return u;
  });
  await setCredential(String(user._id), await bcrypt.hash(body.password, 10));
  const out = await getAuth().api.signInEmail({ body: { email, password: body.password }, returnHeaders: true });
  forwardCookies(out, res);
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
      githubConnected: Boolean(await githubToken(req)),
      onboardingDone: Boolean(user.onboardingDone),
    },
    tenant: tenant ? { id: tenant._id, name: tenant.name } : null,
  });
});

// ---- GitHub sign-in / connect: Better Auth runs the handshake; these two routes start it and translate its failures ----
const LOGIN_URL = (reason: string) => `${config.webOrigin}/login?github=${reason}`;
const CONNECT_URL = (reason: string) => `${config.webOrigin}/onboarding?step=4&github=${reason}`;

authRouter.get("/github", async (req, res) => {
  if (!githubLoginConfigured()) throw new AppError(503, "github_not_configured", "GitHub OAuth is not configured on this server");
  // Connecting needs ?connect=1 AND a valid student session, so a stale cookie can never turn "sign in" into "connect".
  const claims = req.query.connect === "1" ? await readSession(req) : null;
  const headers = fromNodeHeaders(req.headers);
  const failed = (mode: string) => `${authBaseUrl()}/api/auth/github/failed?mode=${mode}`;
  const out =
    claims?.role === "student"
      ? await getAuth().api.linkSocialAccount({ body: { provider: "github", callbackURL: CONNECT_URL("connected"), errorCallbackURL: failed("connect"), disableRedirect: true }, headers, returnHeaders: true })
      : await getAuth().api.signInSocial({ body: { provider: "github", callbackURL: `${config.webOrigin}/`, errorCallbackURL: failed("login"), disableRedirect: true }, headers, returnHeaders: true });
  if (!out.response.url) throw new AppError(502, "github_unavailable", "GitHub sign-in could not be started");
  forwardCookies(out, res);
  res.redirect(out.response.url);
});

// Better Auth's error codes (the `error` query value) -> the reasons the web pages already understand.
const FAILURE_REASON: Record<string, string> = {
  account_already_linked_to_different_user: "taken",
  signup_disabled: "no_account",
  account_not_linked: "no_account",
  account_erased: "no_account",
  role_retired: "retired",
};
authRouter.get("/github/failed", (req, res) => {
  const connecting = req.query.mode === "connect";
  const code = String(req.query.error ?? "");
  // At sign-in, a refused link (an officer, or a role that may not use GitHub) reads as "no account"; while connecting it is a plain failure.
  const reason = FAILURE_REASON[code] ?? (!connecting && code === "unable_to_link_account" ? "no_account" : "error");
  res.redirect(connecting ? CONNECT_URL(reason) : LOGIN_URL(reason));
});

authRouter.post("/logout", async (req, res) => {
  const out = await getAuth().api.signOut({ headers: fromNodeHeaders(req.headers), returnHeaders: true }).catch(() => null);
  if (out) forwardCookies(out, res);
  res.clearCookie(LEGACY_COOKIE);
  res.json({ ok: true });
});
