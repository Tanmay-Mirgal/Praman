import { Router } from "express";
import { z } from "zod";
import { applicationPlacement, PLACEMENT_LABEL, studentPlacement, type PlacementStatus } from "@praman/shared";
import { Application, Drive, User } from "../../db/models";
import { csvCell } from "../../util/csv";

/**
 * Placement reports for the officer's own college: who is placed, at what package, who has an offer pending, and
 * everyone else. Counted from applications (an offer counts as Placed only once it is accepted), the same rule Analytics uses.
 */
export const reportsRouter = Router();

const TABS = ["placed", "offers", "not_placed", "all"] as const;
const query = z.object({ tab: z.enum(TABS).default("all"), branch: z.string().trim().max(60).optional(), q: z.string().trim().max(80).optional() });

const RANK: Record<PlacementStatus, number> = { placed: 5, offered: 4, in_process: 3, declined: 2, not_selected: 1, not_applied: 0 };
const round1 = (n: number) => Math.round(n * 10) / 10;
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return round1(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
};

interface Row {
  studentId: string;
  name: string;
  email: string;
  branch: string | null;
  gradYear: number | null;
  cgpa: number | null;
  status: PlacementStatus;
  statusLabel: string;
  company: string | null;
  roleTitle: string | null;
  ctcLpa: number | null;
  offeredAt: string | null;
}

async function build(f: z.infer<typeof query>) {
  const [students, apps, drives] = await Promise.all([
    User.find({ role: "student", erasedAt: { $exists: false }, isPreviousBatch: { $ne: true } }).lean(),
    Application.find().lean(),
    Drive.find().select("company roleTitle ctcLpa").lean(),
  ]);
  const driveOf = new Map(drives.map((d) => [String(d._id), d]));
  const byStudent = new Map<string, typeof apps>();
  for (const a of apps) byStudent.set(String(a.userId), [...(byStudent.get(String(a.userId)) ?? []), a]);

  const all: Row[] = students.map((s) => {
    const mine = byStudent.get(String(s._id)) ?? [];
    const status = studentPlacement(mine);
    // The application that produced the best outcome (the latest one if several tie).
    const best = mine
      .filter((a) => RANK[applicationPlacement(a)] === RANK[status])
      .sort((a, b) => new Date(b.updatedAt ?? 0).getTime() - new Date(a.updatedAt ?? 0).getTime())[0];
    const d = best ? driveOf.get(String(best.driveId)) : undefined;
    const hasOffer = status === "placed" || status === "offered" || status === "declined";
    const offeredAt = hasOffer ? best?.stageHistory?.filter((h) => h.stage === "offered").at(-1)?.at : undefined;
    return {
      studentId: String(s._id),
      name: s.name,
      email: s.collegeEmail ?? s.email ?? "",
      branch: s.branch ?? null,
      gradYear: s.gradYear ?? null,
      cgpa: s.academicConfirmedAt && typeof s.cgpa === "number" ? s.cgpa : null,
      status,
      statusLabel: PLACEMENT_LABEL[status],
      company: hasOffer || status === "in_process" ? (d?.company ?? null) : null,
      roleTitle: hasOffer || status === "in_process" ? (d?.roleTitle ?? null) : null,
      ctcLpa: hasOffer ? (best?.offer?.ctc ?? d?.ctcLpa ?? null) : null,
      offeredAt: offeredAt ? new Date(offeredAt).toISOString() : null,
    };
  });

  const placedRows = all.filter((r) => r.status === "placed");
  const lpas = placedRows.map((r) => r.ctcLpa).filter((n): n is number => typeof n === "number");
  const companies = new Map<string, { company: string; placed: number; lpas: number[] }>();
  for (const r of placedRows) {
    const c = companies.get(r.company ?? "Unknown") ?? { company: r.company ?? "Unknown", placed: 0, lpas: [] };
    c.placed++;
    if (typeof r.ctcLpa === "number") c.lpas.push(r.ctcLpa);
    companies.set(c.company, c);
  }
  const summary = {
    students: all.length,
    placed: placedRows.length,
    offersPending: all.filter((r) => r.status === "offered").length,
    notPlaced: all.filter((r) => r.status !== "placed" && r.status !== "offered").length,
    placementRate: all.length ? Math.round((placedRows.length / all.length) * 100) : null,
    averageLpa: lpas.length ? round1(lpas.reduce((a, b) => a + b, 0) / lpas.length) : null,
    medianLpa: median(lpas),
    highestLpa: lpas.length ? Math.max(...lpas) : null,
    byCompany: [...companies.values()]
      .map((c) => ({ company: c.company, placed: c.placed, averageLpa: c.lpas.length ? round1(c.lpas.reduce((a, b) => a + b, 0) / c.lpas.length) : null }))
      .sort((a, b) => b.placed - a.placed),
    branches: [...new Set(all.map((r) => r.branch ?? "Not set"))].sort(),
  };

  const needle = f.q?.toLowerCase();
  const rows = all
    .filter((r) => (f.tab === "placed" ? r.status === "placed" : f.tab === "offers" ? r.status === "offered" : f.tab === "not_placed" ? r.status !== "placed" && r.status !== "offered" : true))
    .filter((r) => !f.branch || (r.branch ?? "Not set") === f.branch)
    .filter((r) => !needle || r.name.toLowerCase().includes(needle) || (r.company ?? "").toLowerCase().includes(needle))
    // Placed first, highest package first; everyone else by name.
    .sort((a, b) => RANK[b.status] - RANK[a.status] || (b.ctcLpa ?? -1) - (a.ctcLpa ?? -1) || a.name.localeCompare(b.name));
  return { rows, summary };
}

reportsRouter.get("/reports", async (req, res) => {
  const f = query.parse(req.query);
  const { rows, summary } = await build(f);
  res.json({
    tab: f.tab,
    rows,
    summary,
    source: `Counted from ${summary.students} student(s) and their applications at your college. A student is Placed only after an officer records the offer as accepted.`,
  });
});

reportsRouter.get("/reports.csv", async (req, res) => {
  const f = query.parse(req.query);
  const { rows } = await build(f);
  const header = ["Name", "Email", "Branch", "Grad year", "CGPA (confirmed)", "Status", "Company", "Role", "Package (LPA)", "Offer date"];
  const lines = rows.map((r) => [r.name, r.email, r.branch, r.gradYear, r.cgpa, r.statusLabel, r.company, r.roleTitle, r.ctcLpa, r.offeredAt?.slice(0, 10)].map(csvCell).join(","));
  res.type("text/csv").setHeader("Content-Disposition", `attachment; filename="placement-report-${f.tab}.csv"`);
  res.send([header.map(csvCell).join(","), ...lines].join("\r\n"));
});
