import "express-async-errors";
import { Router } from "express";
import { Types } from "mongoose";
import { gapBreakdown, rankCompanies, sameSkill, type DriveFitInput, type FitSkill, type GapTier } from "@praman/shared";
import { Application, Drive } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { loadStudentContext, matchFor, type StudentContext } from "../drives/matching";

export const targetsRouter = Router();

/** How one skill stands for this student. A lapsed proof is "expired" (it still scores as claimed, but the fix is different). */
function tierOf(ctx: StudentContext, skill: string, scored: GapTier | null): GapTier {
  if (scored === null) return "missing";
  const v = ctx.views.find((x) => sameSkill(x.name, skill));
  return v?.proof.state === "expired" ? "expired" : scored;
}

/**
 * Companies hiring now, best fit first. The score is the same deterministic weighted match the drives list uses (matchFor),
 * so the two screens can never disagree; this only groups drives by company and explains the gap.
 */
targetsRouter.get("/me/targets", requireAuth, requireRole("student"), async (req, res) => {
  const uid = new Types.ObjectId(req.user!.id);
  const now = new Date();
  const [drives, ctx, apps] = await Promise.all([Drive.find({ status: "published" }).lean(), loadStudentContext(uid), Application.find({ userId: uid }).select("driveId stage").lean()]);
  const applied = new Map(apps.map((a) => [String(a.driveId), a.stage]));
  const open = drives.filter((d) => {
    const dl = d.deadline ?? d.date ?? null;
    return !dl || new Date(dl).getTime() >= now.getTime();
  });
  const inputs: DriveFitInput[] = open.map((d) => {
    const dm = matchFor(ctx, d as never);
    const skills: FitSkill[] = [
      ...dm.match.mustHave.map((m) => ({ skill: m.skill, kind: "required" as const, tier: tierOf(ctx, m.skill, m.tier) })),
      ...dm.match.goodToHave.map((m) => ({ skill: m.skill, kind: "preferred" as const, tier: tierOf(ctx, m.skill, m.tier) })),
    ];
    return { driveId: String(d._id), company: d.company, roleTitle: d.roleTitle, deadline: (d.deadline ?? d.date ?? null)?.toISOString() ?? null, ctcLpa: d.ctcLpa ?? null, score: dm.match.score, bucket: dm.match.bucket, academics: dm.match.academics, tab: dm.tab, skills };
  });
  res.json({ companies: rankCompanies(inputs).map((c) => ({ ...c, gap: gapBreakdown(c.skills), application: applied.get(c.driveId) ?? null })) });
});
