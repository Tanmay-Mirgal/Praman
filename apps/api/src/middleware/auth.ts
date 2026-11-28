import type { Request, RequestHandler, Response } from "express";
import jwt from "jsonwebtoken";
import type { SessionUser } from "@praman/shared";
import { config } from "../config";
import { unauthorized } from "../util/errors";
import { runWithTenant } from "../db/context";

export const COOKIE_NAME = "praman_session";

export interface SessionClaims extends SessionUser {
  /** AES-GCM encrypted GitHub token; lives only inside the signed cookie, never in the DB. */
  ghToken?: string;
}

declare module "express-serve-static-core" {
  interface Request {
    user?: SessionClaims;
  }
}

export function signSession(claims: SessionClaims): string {
  return jwt.sign(claims, config.jwtSecret, { expiresIn: "8h" });
}

export function setSessionCookie(res: Response, claims: SessionClaims): void {
  res.cookie(COOKIE_NAME, signSession(claims), {
    httpOnly: true,
    sameSite: "lax",
    secure: config.isProd,
    maxAge: 8 * 3600 * 1000,
  });
}

export function readSession(req: Request): SessionClaims | null {
  const token = (req.cookies as Record<string, string> | undefined)?.[COOKIE_NAME];
  if (!token) return null;
  try {
    return jwt.verify(token, config.jwtSecret) as SessionClaims;
  } catch {
    return null;
  }
}

/** Requires a session and runs the rest of the request inside the user's tenant context. */
export const requireAuth: RequestHandler = (req, _res, next) => {
  const claims = readSession(req);
  if (!claims) return next(unauthorized());
  req.user = claims;
  runWithTenant(claims.tenantId, () => next());
};
