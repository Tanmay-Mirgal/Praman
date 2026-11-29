import "express-async-errors";
import { Router } from "express";
import { z } from "zod";
import { alignDemand, buildHeatmap, demandTrend, type DemandSnapshotRow } from "@praman/shared";
import { DemandSnapshot } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { cohortRows, publishedDemand, recordDemandSnapshot } from "./service";

export const cohortRouter = Router();
cohortRouter.use("/officer", requireAuth, requireRole("officer"));

const TOP = 12;
const query = z.object({
  by: z.enum(["branch", "batch"]).default("branch"),
  skills: z.string().max(600).optional(), // comma-separated override; at most 20 names
});

/** Verified share of each branch (or batch) for the skills employers ask for most, or for the skills the officer names. */
cohortRouter.get("/officer/cohort/heatmap", async (req, res) => {
  const q = query.parse(req.query);
  const named = (q.skills ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 20);
  const skills = named.length ? named : (await publishedDemand()).skills.slice(0, TOP).map((s) => s.skill);
  res.json(buildHeatmap(await cohortRows(skills), skills, q.by));
});

/** What recruiters' published drives ask for, against how many students can prove it, with the week-by-week trend. */
cohortRouter.get("/officer/demand", async (_req, res) => {
  const demand = await publishedDemand();
  await recordDemandSnapshot(); // keeps this week current even when the background job has not run yet
  const top = demand.skills.slice(0, TOP);
  const [rows, snaps] = await Promise.all([cohortRows(top.map((s) => s.skill)), DemandSnapshot.find().sort({ week: -1 }).limit(12).lean()]);
  const history: DemandSnapshotRow[] = snaps.map((s) => ({ week: s.week, total: s.total, counts: Object.fromEntries((s.skills ?? []).map((x) => [x.skill ?? "", x.drives ?? 0])) }));
  const aligned = alignDemand(
    { total: demand.total, skills: top.map((s) => ({ skill: s.skill, drives: s.drives })) },
    top.map((s) => ({ skill: s.skill, verified: rows.filter((r) => r.skills[s.skill] === "verified").length, students: rows.length })),
  );
  res.json({
    drives: demand.total,
    students: rows.length,
    source: `Counted over ${demand.total} published drive(s) at your college (required and preferred skills); no outside market data`,
    trend: { points: history.length, since: history.length ? history[history.length - 1].week : null },
    skills: aligned.map((a) => ({ ...a, sample: top.find((s) => s.skill === a.skill)?.sample ?? [], trend: demandTrend(history, a.skill) })),
  });
});
