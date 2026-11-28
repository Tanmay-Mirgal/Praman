import { Router } from "express";
import { z } from "zod";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { ctcStats, reached } from "@praman/shared";
import { Application, Drive, Tenant, User } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { append } from "../audit/audit";
import { loadPlacementMetrics } from "../pipeline/metrics";

export const reportsRouter = Router();
reportsRouter.use(requireAuth, requireRole("officer"));

interface BranchRow {
  batch: number;
  branch: string;
  total: number;
  placed: number;
  higherStudies: number;
  mean: number | null;
  median: number | null;
  max: number | null;
}

const CURRENT_BATCH = 2026;

async function buildReport() {
  const [students, apps, drives, metrics] = await Promise.all([
    User.find({ role: "student" }).select("branch batchYear higherStudies pastOutcome").lean(),
    Application.find().lean(),
    Drive.find().sort({ date: 1 }).lean(),
    loadPlacementMetrics(),
  ]);
  const placedCtc = new Map<string, number>(); // userId -> best CTC
  for (const a of apps) {
    if (!reached(a.stageHistory.map((h) => ({ stage: h.stage as never, at: h.at as Date })), "offered")) continue;
    if (a.offer?.ctc) placedCtc.set(String(a.userId), Math.max(placedCtc.get(String(a.userId)) ?? 0, a.offer.ctc));
    else if (!placedCtc.has(String(a.userId))) placedCtc.set(String(a.userId), 0);
  }

  for (const s of students) {
    if (s.pastOutcome?.placed) placedCtc.set(String(s._id), s.pastOutcome.ctc ?? 0);
  }

  const groups = new Map<string, typeof students>();
  for (const s of students) {
    const key = `${s.batchYear ?? CURRENT_BATCH}|${s.branch ?? "Unknown"}`;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const branches: BranchRow[] = [...groups.entries()]
    .map(([key, list]) => {
      const [batch, branch] = key.split("|");
      const placedList = list.filter((s) => placedCtc.has(String(s._id)));
      const stats = ctcStats(placedList.map((s) => placedCtc.get(String(s._id)) ?? 0).filter((v) => v > 0));
      return {
        batch: Number(batch),
        branch,
        total: list.length,
        placed: placedList.length,
        higherStudies: list.filter((s) => s.higherStudies).length,
        ...stats,
      };
    })
    .sort((a, b) => b.batch - a.batch || a.branch.localeCompare(b.branch));

  const driveRows = drives.map((d) => {
    const list = apps.filter((a) => String(a.driveId) === String(d._id));
    const h = (a: (typeof apps)[number]) => a.stageHistory.map((x) => ({ stage: x.stage as never, at: x.at as Date }));
    return {
      company: d.company,
      role: d.roleTitle,
      date: d.date.toISOString().slice(0, 10),
      applied: list.length,
      shortlisted: list.filter((a) => reached(h(a), "shortlisted")).length,
      offered: list.filter((a) => reached(h(a), "offered")).length,
    };
  });
  return { metrics, branches, drives: driveRows };
}

const pct = (v: number | null) => (v === null ? "n/a" : `${(v * 100).toFixed(1)}%`);
const num = (v: number | null, d = 1) => (v === null ? "n/a" : v.toFixed(d));

reportsRouter.get("/accreditation", async (req, res) => {
  const format = z.enum(["json", "pdf", "xlsx"]).default("json").parse(req.query.format);
  const tenant = await Tenant.findById(req.user!.tenantId).lean();
  const report = await buildReport();
  const title = `${tenant?.name ?? "College"} - Placement and career outcomes`;
  const m = report.metrics;

  if (format === "json") return void res.json({ title, ...report });
  await append(req.user!.id, "report.exported", { report: "accreditation", format });

  if (format === "xlsx") {
    const wb = new ExcelJS.Workbook();
    const sum = wb.addWorksheet("Summary");
    sum.addRows([
      [title],
      ["Synthetic data. Figures are illustrative."],
      [],
      ["Placement rate", pct(m.placementRate)],
      ["Verified skill coverage", pct(m.verifiedSkillCoverage)],
      ["Skill-gap closure rate", pct(m.gapClosureRate)],
      ["Shortlist-to-offer ratio", pct(m.shortlistToOfferRatio)],
      ["Avg time to shortlist (days)", num(m.avgTimeToShortlistDays)],
      ["Recruiter feedback per shortlisted candidate", num(m.recruiterEngagement, 2)],
    ]);
    sum.getColumn(1).width = 46;
    const br = wb.addWorksheet("Branch-wise outcomes");
    br.addRow(["Batch", "Branch", "Students", "Placed", "Higher studies", "Mean CTC (LPA)", "Median CTC", "Max CTC"]);
    for (const b of report.branches) br.addRow([b.batch, b.branch, b.total, b.placed, b.higherStudies, b.mean, b.median, b.max]);
    br.getRow(1).font = { bold: true };
    const dr = wb.addWorksheet("Drive-wise");
    dr.addRow(["Company", "Role", "Date", "Applied", "Shortlisted", "Offered"]);
    for (const d of report.drives) dr.addRow([d.company, d.role, d.date, d.applied, d.shortlisted, d.offered]);
    dr.getRow(1).font = { bold: true };
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="placement-report.xlsx"');
    await wb.xlsx.write(res);
    return void res.end();
  }

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", 'attachment; filename="placement-report.pdf"');
  const doc = new PDFDocument({ margin: 50 });
  doc.pipe(res);
  doc.fontSize(18).text(title);
  doc.fontSize(9).fillColor("#a15c07").text("Synthetic data. Figures are illustrative.").fillColor("#000");
  doc.moveDown().fontSize(13).text("Summary");
  doc.fontSize(10);
  for (const [k, v] of [
    ["Placement rate", pct(m.placementRate)],
    ["Verified skill coverage", pct(m.verifiedSkillCoverage)],
    ["Skill-gap closure rate", pct(m.gapClosureRate)],
    ["Shortlist-to-offer ratio", pct(m.shortlistToOfferRatio)],
    ["Avg time to shortlist (days)", num(m.avgTimeToShortlistDays)],
  ]) doc.text(`${k}: ${v}`);
  doc.moveDown().fontSize(13).text("Branch-wise outcomes");
  doc.fontSize(9);
  for (const b of report.branches) {
    doc.text(`${b.batch}  ${b.branch}: ${b.placed}/${b.total} placed, ${b.higherStudies} higher studies, CTC mean ${num(b.mean)} / median ${num(b.median)} / max ${num(b.max)} LPA`);
  }
  doc.moveDown().fontSize(13).text("Drive-wise");
  doc.fontSize(9);
  for (const d of report.drives) doc.text(`${d.date}  ${d.company} (${d.role}): applied ${d.applied}, shortlisted ${d.shortlisted}, offered ${d.offered}`);
  doc.end();
});
