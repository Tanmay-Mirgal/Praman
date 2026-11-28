import { Router } from "express";
import { requireAuth, setSessionCookie } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { User } from "../../db/models";
import { grantConsent, revokeConsent } from "./service";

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

consentRouter.post("/grant", async (req, res) => {
  const u = await grantConsent(req.user!.id);
  res.json({ granted: true, consentAt: u.consentAt });
});

consentRouter.post("/revoke", async (req, res) => {
  const result = await revokeConsent(req.user!.id);
  // Drop the GitHub token claim from the session as well.
  const { ghToken: _drop, ...claims } = req.user!;
  void _drop;
  setSessionCookie(res, { id: claims.id, tenantId: claims.tenantId, role: claims.role, name: claims.name });
  res.json({ granted: false, ...result });
});
