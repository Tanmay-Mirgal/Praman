import type { RequestHandler } from "express";
import type { UserRole } from "@praman/shared";
import { forbidden, unauthorized } from "../util/errors";

export const requireRole =
  (...roles: UserRole[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden("Your role cannot do this"));
    next();
  };
