import { Router } from "express";
import { Tenant } from "../../db/models";
import { runWithTenant } from "../../db/context";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { expireSkills } from "../skills/stateMachine";

export const adminRouter = Router();
adminRouter.use(requireAuth, requireRole("officer"));

// Officers can only expire skills inside their own tenant.
adminRouter.post("/run-expiry", async (_req, res) => {
  res.json({ expired: await expireSkills() });
});

/** Run expiry for every tenant (server start). */
export async function expireAllTenants(): Promise<number> {
  let total = 0;
  for (const t of await Tenant.find().lean()) {
    total += await runWithTenant(String(t._id), () => expireSkills());
  }
  return total;
}
