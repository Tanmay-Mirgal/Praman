import type { Request, RequestHandler } from "express";
import { fromNodeHeaders } from "better-auth/node";
import type { SessionUser } from "@praman/shared";
import { User } from "../db/models";
import { runWithTenant } from "../db/context";
import { tenantIdOf, unscoped } from "../db/tenantPlugin";
import { forwardCookies } from "../modules/auth/cookies";
import { ACTIVE_ROLES, getAuth } from "../modules/auth/betterAuth";
import { unauthorized } from "../util/errors";

export type SessionClaims = SessionUser;

declare module "express-serve-static-core" {
  interface Request {
    user?: SessionClaims;
  }
}

/**
 * The signed-in user, or null. Better Auth proves who the session belongs to; role and tenant are then read from the Praman
 * user document itself (never from the cookie), so a retired role or an erased account loses access on the very next request.
 */
export async function readSession(req: Request): Promise<SessionClaims | null> {
  const session = await getAuth().api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return null;
  const user = await unscoped(User.findById(session.user.id).lean());
  if (!user || user.erasedAt || !ACTIVE_ROLES.includes(user.role)) return null;
  return { id: String(user._id), tenantId: tenantIdOf(user), role: user.role as SessionClaims["role"], name: user.name };
}

/** Requires a session and runs the rest of the request inside the user's tenant context. */
export const requireAuth: RequestHandler = async (req, res, next) => {
  const claims = await readSession(req);
  if (!claims) {
    // A session for a user that no longer exists (for example a cookie from another database): end it so the browser drops the cookie.
    const out = await getAuth().api.signOut({ headers: fromNodeHeaders(req.headers), returnHeaders: true }).catch(() => null);
    if (out) forwardCookies(out, res);
    return next(unauthorized());
  }
  req.user = claims;
  runWithTenant(claims.tenantId, () => next());
};
