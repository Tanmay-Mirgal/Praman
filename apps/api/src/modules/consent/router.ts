import { Router } from "express";
import { Types } from "mongoose";
import { Profile, User } from "../../db/models";
import { requireAuth, setSessionCookie } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError } from "../../util/errors";
import { append } from "../audit/audit";

export const consentRouter = Router();
consentRouter.use(requireAuth, requireRole("student"));

consentRouter.get("/", async (req, res) => {
  const u = await User.findById(req.user!.id).lean();
  res.json({
    granted: Boolean(u?.consentAt && !u.consentRevokedAt),
    consentAt: u?.consentAt ?? null,
    consentRevokedAt: u?.consentRevokedAt ?? null,
  });
});

// Consent covers one thing: reading the repositories the student selects.
consentRouter.post("/grant", async (req, res) => {
  const user = await User.findById(req.user!.id);
  if (!user) throw new AppError(404, "not_found", "User not found");
  user.consentAt = new Date();
  user.consentRevokedAt = undefined;
  await user.save();
  await append(req.user!.id, "consent.granted", {});
  res.json({ granted: true, consentAt: user.consentAt });
});

// Revoking removes everything read from GitHub and drops the token from the session.
consentRouter.post("/revoke", async (req, res) => {
  const user = await User.findById(req.user!.id);
  if (!user) throw new AppError(404, "not_found", "User not found");
  const profile = await Profile.findOne({ userId: new Types.ObjectId(req.user!.id) });
  let removed = 0;
  if (profile) {
    for (const p of [...profile.projects]) {
      if (!p.repo) continue;
      removed++;
      if (p.origin === "github") profile.projects.pull(p._id);
      else {
        p.set("repo", undefined);
        if (/github\.com/i.test(p.link ?? "")) p.link = "";
      }
    }
    await profile.save();
  }
  user.consentAt = undefined;
  user.consentRevokedAt = new Date();
  user.githubTokenEnc = undefined;
  await user.save();
  await append(req.user!.id, "consent.revoked", { reposRemoved: removed });
  const claims = req.user!;
  setSessionCookie(res, { id: claims.id, tenantId: claims.tenantId, role: claims.role, name: claims.name });
  res.json({ granted: false, reposRemoved: removed });
});
