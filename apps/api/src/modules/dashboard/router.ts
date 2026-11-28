import { Router } from "express";
import { evaluate } from "@praman/shared";
import { Appeal, Drive, Jd, RuleSet, Skill, StudentSkill, User } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { loadCohort, parseDefinition } from "../decisions/service";

export const dashboardRouter = Router();
dashboardRouter.use(requireAuth, requireRole("officer"));

const STATES = ["claimed", "evidence_linked", "verified", "expired"] as const;

dashboardRouter.get("/heatmap", async (_req, res) => {
  const [rows, skills] = await Promise.all([
    StudentSkill.aggregate<{ _id: { skillId: unknown; state: string }; n: number }>([
      { $group: { _id: { skillId: "$skillId", state: "$state" }, n: { $sum: 1 } } },
    ]),
    Skill.find().lean(),
  ]);
  const counts = new Map<string, Record<string, number>>();
  for (const r of rows) {
    const k = String(r._id.skillId);
    counts.set(k, { ...(counts.get(k) ?? {}), [r._id.state]: r.n });
  }
  const heat = skills
    .filter((s) => counts.has(String(s._id)))
    .map((s) => {
      const c = counts.get(String(s._id)) ?? {};
      return { skillId: s._id, label: s.label, ...Object.fromEntries(STATES.map((st) => [st, c[st] ?? 0])) };
    })
    .sort((a, b) => String(a.label).localeCompare(String(b.label)));
  res.json({ states: STATES, rows: heat });
});

dashboardRouter.get("/metrics", async (_req, res) => {
  const [verifiedRows, openAppeals, drives, cohort] = await Promise.all([
    StudentSkill.find({ state: "verified" }).select("userId").lean(),
    Appeal.countDocuments({ status: "open" }),
    Drive.find().lean(),
    loadCohort(),
  ]);
  const eligiblePerDrive = [];
  for (const d of drives) {
    const rs = await RuleSet.findById(d.ruleSetId).lean();
    if (!rs) continue;
    const def = parseDefinition(rs.definition);
    eligiblePerDrive.push({
      driveId: d._id,
      company: d.company,
      roleTitle: d.roleTitle,
      eligible: cohort.filter((s) => evaluate(s, s.verifiedSkillIds, def).eligible).length,
      total: cohort.length,
    });
  }
  res.json({
    studentsWithVerifiedSkill: new Set(verifiedRows.map((r) => String(r.userId))).size,
    totalVerifiedSkills: verifiedRows.length,
    eligiblePerDrive,
    openAppeals,
  });
});

dashboardRouter.get("/demand-supply", async (_req, res) => {
  const [jds, supply, skills] = await Promise.all([
    Jd.find({ status: "approved" }).lean(),
    StudentSkill.aggregate<{ _id: unknown; n: number }>([
      { $match: { state: "verified" } },
      { $group: { _id: "$skillId", n: { $sum: 1 } } },
    ]),
    Skill.find().lean(),
  ]);
  const demand = new Map<string, number>();
  for (const jd of jds) for (const id of new Set(jd.extractedSkills.map(String))) demand.set(id, (demand.get(id) ?? 0) + 1);
  const sup = new Map(supply.map((s) => [String(s._id), s.n]));
  const rows = skills
    .filter((s) => demand.has(String(s._id)) || sup.has(String(s._id)))
    .map((s) => ({
      skillId: s._id,
      label: s.label,
      demand: demand.get(String(s._id)) ?? 0,
      supply: sup.get(String(s._id)) ?? 0,
    }))
    .sort((a, b) => b.demand - a.demand || a.label.localeCompare(b.label));
  res.json({ rows, totalStudents: await User.countDocuments({ role: "student" }) });
});
