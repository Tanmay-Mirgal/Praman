import "express-async-errors";
import { Router } from "express";
import { z } from "zod";
import { User } from "../../db/models";
import { Tenant } from "../../db/models/Tenant";
import { runWithTenant } from "../../db/context";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError, notFound } from "../../util/errors";
import { signPayload, verifyPayload } from "../../util/sign";
import { append } from "../audit/audit";
import { buildProfileView } from "../profile/router";
import { sameSkill } from "@praman/shared";

export const shareRouter = Router();

const DAYS = 30;
interface SharePayload {
  u: string;
  t: string;
  exp: number;
  /** When the link was made. Links made before revocation existed have none; it is then derived from `exp`. */
  iat?: number;
  /** Skills the student chose to show. Absent means every verified skill. */
  s?: string[];
}

const encode = (p: SharePayload) => `${Buffer.from(JSON.stringify(p)).toString("base64url")}.${signPayload(p)}`;

function decode(token: string): SharePayload {
  const [body, sig] = token.split(".");
  try {
    const p = JSON.parse(Buffer.from(body ?? "", "base64url").toString()) as SharePayload;
    if (!sig || typeof p.u !== "string" || typeof p.t !== "string" || typeof p.exp !== "number" || (p.s !== undefined && !Array.isArray(p.s)) || !verifyPayload(p, sig)) throw new Error("bad");
    return p;
  } catch {
    throw new AppError(404, "bad_link", "This proof link is not valid");
  }
}

// The student creates the link themselves; it exposes only Verified skills and the evidence behind them.
shareRouter.post("/me/share", requireAuth, requireRole("student"), async (req, res) => {
  const { skills } = z.object({ skills: z.array(z.string().trim().min(1).max(60)).max(30).optional() }).parse(req.body ?? {});
  const now = Date.now();
  const exp = now + DAYS * 24 * 3600 * 1000;
  const token = encode({ u: req.user!.id, t: req.user!.tenantId, exp, iat: now, ...(skills?.length ? { s: skills } : {}) });
  await append(req.user!.id, "profile.share_created", { expiresAt: new Date(exp).toISOString(), skills: skills?.length ?? "all" });
  res.status(201).json({ token, expiresAt: new Date(exp).toISOString() });
});

// Every link made so far stops working at once. Links made afterwards are unaffected.
shareRouter.delete("/me/share", requireAuth, requireRole("student"), async (req, res) => {
  await User.updateOne({ _id: req.user!.id }, { $set: { shareRevokedAt: new Date() } });
  await append(req.user!.id, "profile.share_revoked", {});
  res.json({ ok: true });
});

shareRouter.get("/public/profile/:token", async (req, res) => {
  const p = decode(req.params.token);
  if (p.exp < Date.now()) throw new AppError(410, "link_expired", "This proof link has expired. Ask the student for a new one.");
  const out = await runWithTenant(p.t, async () => {
    const user = await User.findById(p.u).lean();
    if (!user || user.erasedAt) throw notFound("Profile");
    const issuedAt = p.iat ?? p.exp - DAYS * 24 * 3600 * 1000;
    if (user.shareRevokedAt && issuedAt <= new Date(user.shareRevokedAt).getTime()) throw new AppError(410, "link_revoked", "The student has turned this proof link off.");
    const view = await buildProfileView(p.u);
    const college = await Tenant.findById(p.t).lean();
    return {
      name: view.user.name,
      college: college?.name ?? null,
      branch: view.user.branch,
      gradYear: view.user.gradYear,
      targetRole: view.user.targetRole,
      readiness: view.readiness,
      // Only Verified skills are public. Claims and in-progress skills are never shown.
      verifiedSkills: view.skills.filter((s) => s.status === "verified" && (!p.s || p.s.some((n) => sameSkill(n, s.name)))).map((s) => ({ name: s.name, category: s.category, proof: s.support.map((x) => ({ type: x.type, label: x.label })) })),
      // A link that shows only chosen skills says nothing about the rest.
      unverifiedCount: p.s ? null : view.skills.filter((s) => s.status !== "verified").length,
      expiresAt: new Date(p.exp).toISOString(),
    };
  });
  res.setHeader("Cache-Control", "private, no-store");
  res.json(out);
});
