import { Router } from "express";
import bcrypt from "bcryptjs";
import { loginSchema, registerSchema } from "@praman/shared";
import { Tenant, User } from "../../db/models";
import { runWithTenant } from "../../db/context";
import { tenantIdOf, unscoped } from "../../db/tenantPlugin";
import { COOKIE_NAME, requireAuth, setSessionCookie } from "../../middleware/auth";
import { AppError, parseObjectId, unauthorized } from "../../util/errors";
import { append } from "../audit/audit";
import { githubToken } from "../github/token";
import { finishGithub, startGithub } from "./githubLogin";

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
  if (!user) {
    res.clearCookie(COOKIE_NAME); // the session names a user that no longer exists (for example a cookie from another database)
    throw unauthorized();
  }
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

authRouter.post("/logout", (_req, res) => {
  res.clearCookie(COOKIE_NAME);
  res.json({ ok: true });
});

// ---- GitHub sign-in / connect, run by Better Auth (see betterAuth.ts and githubLogin.ts) ----
authRouter.get("/github", startGithub);
authRouter.get("/github/bridge", async (req, res) => {
  await finishGithub(req, res);
});
