import { Router } from "express";
import { Application, Appeal, Drive, EmailJob, Roadmap, SignoffRequest, User } from "../../db/models";
import { applicationPlacement } from "@praman/shared";
import { loadStudentContexts } from "../drives/matching";

/** Placement analytics for the officer's own college (the tenant plugin scopes every query). All numbers are counted from stored records. */
export const analyticsRouter = Router();

const DAY = 24 * 3600 * 1000;
const PLACED = ["offered", "joined"];
const SHORTLISTED = ["shortlisted", "interview_scheduled", "interviewed", "offered", "joined"];
const INTERVIEWED = ["interview_scheduled", "interviewed", "offered", "joined"];
const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);

/** Monday 00:00 UTC of the week containing `t`. */
const weekStart = (t: number) => {
  const d = new Date(t);
  const day = d.getUTCDay() || 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - (day - 1));
};

analyticsRouter.get("/analytics", async (_req, res) => {
  const now = Date.now();
  const [students, drives, apps, roadmaps, signoffs, appeals, jobs] = await Promise.all([
    User.find({ role: "student", erasedAt: { $exists: false }, isPreviousBatch: { $ne: true } }).lean(),
    Drive.find().lean(),
    Application.find().lean(),
    Roadmap.find({ status: "ready" }).select("userId milestones.done").lean(),
    SignoffRequest.find().select("status").lean(),
    Appeal.find({ active: true }).select("status").lean(),
    EmailJob.find().select("status").lean(),
  ]);
  const studentIds = new Set(students.map((s) => String(s._id)));
  const own = apps.filter((a) => studentIds.has(String(a.userId)));
  const stageCount = (stages: string[]) => own.filter((a) => stages.includes(a.stage)).length;
  const published = drives.filter((d) => d.status === "published");
  const deadlineOf = (d: { deadline?: Date | null; date?: Date | null }) => (d.deadline ?? d.date)?.getTime() ?? null;

  // Funnel: each step counts applications that reached it or went past it.
  const funnel = [
    { key: "applied", label: "Applied", count: own.length },
    { key: "shortlisted", label: "Shortlisted", count: stageCount(SHORTLISTED) },
    { key: "interview", label: "Interview scheduled", count: stageCount(INTERVIEWED) },
    { key: "offered", label: "Offered", count: stageCount(PLACED) },
    { key: "accepted", label: "Offer accepted", count: own.filter((a) => applicationPlacement(a) === "placed").length },
  ];

  const perDrive = published.map((d) => {
    const mine = own.filter((a) => String(a.driveId) === String(d._id));
    const dl = deadlineOf(d);
    return {
      id: String(d._id),
      company: d.company,
      roleTitle: d.roleTitle,
      open: dl === null || dl >= now,
      applications: mine.length,
      shortlisted: mine.filter((a) => SHORTLISTED.includes(a.stage)).length,
      offers: mine.filter((a) => PLACED.includes(a.stage)).length,
      avgMatch: avg(mine.map((a) => a.match?.score).filter((n): n is number => typeof n === "number")),
    };
  }).sort((a, b) => b.applications - a.applications);

  // Student-level outcomes and skill tiers (one batch load, not one per student).
  const ctxs = await loadStudentContexts(students.map((s) => s._id), { createMissing: false });
  const placedStudents = new Set(own.filter((a) => applicationPlacement(a) === "placed").map((a) => String(a.userId))); // only an accepted offer counts as placed
  const appliedStudents = new Set(own.map((a) => String(a.userId)));
  const tiers = { verified: 0, project_backed: 0, claimed: 0, expired: 0 };
  const verifiedPerStudent = new Map<string, number>();
  for (const s of students) {
    const views = ctxs.get(String(s._id))?.views ?? [];
    verifiedPerStudent.set(String(s._id), views.filter((v) => v.tier === "verified").length);
    for (const v of views) {
      if (v.proof.state === "expired") tiers.expired++;
      else tiers[v.tier]++;
    }
  }
  const branches = [...new Set(students.map((s) => s.branch ?? "Not set"))].sort();
  const byBranch = branches.map((b) => {
    const rows = students.filter((s) => (s.branch ?? "Not set") === b);
    const id = (s: { _id: unknown }) => String(s._id);
    return {
      branch: b,
      students: rows.length,
      applied: rows.filter((s) => appliedStudents.has(id(s))).length,
      placed: rows.filter((s) => placedStudents.has(id(s))).length,
      avgCgpa: avg(rows.filter((s) => s.academicConfirmedAt && typeof s.cgpa === "number").map((s) => s.cgpa as number)),
      avgVerifiedSkills: avg(rows.map((s) => verifiedPerStudent.get(id(s)) ?? 0)),
    };
  });

  const confirmed = students.filter((s) => s.academicConfirmedAt && typeof s.cgpa === "number");
  const bands = [
    { label: "Below 6", min: 0, max: 6 },
    { label: "6 – 7", min: 6, max: 7 },
    { label: "7 – 8", min: 7, max: 8 },
    { label: "8 – 9", min: 8, max: 9 },
    { label: "9 and above", min: 9, max: 11 },
  ].map((b) => ({ label: b.label, students: confirmed.filter((s) => (s.cgpa as number) >= b.min && (s.cgpa as number) < b.max).length }));

  // Eight weeks of activity, oldest first.
  const thisWeek = weekStart(now);
  const weekly = Array.from({ length: 8 }, (_, i) => {
    const start = thisWeek - (7 - i) * 7 * DAY;
    const end = start + 7 * DAY;
    const inWeek = (t: unknown) => t instanceof Date && t.getTime() >= start && t.getTime() < end;
    return {
      weekStart: new Date(start).toISOString(),
      applications: own.filter((a) => inWeek(a.createdAt)).length,
      shortlisted: own.filter((a) => a.stageHistory.some((h) => h.stage === "shortlisted" && inWeek(h.at))).length,
      offers: own.filter((a) => a.stageHistory.some((h) => h.stage === "offered" && inWeek(h.at))).length,
    };
  });

  const accepted = own.filter((a) => applicationPlacement(a) === "placed" && typeof a.offer?.ctc === "number").map((a) => a.offer!.ctc as number);
  const onboarded = students.filter((s) => s.onboardingDone).length;
  const roadmapPercents = roadmaps.filter((r) => studentIds.has(String(r.userId))).map((r) => (r.milestones.length ? (r.milestones.filter((m) => m.done).length / r.milestones.length) * 100 : 0));

  res.json({
    generatedAt: new Date().toISOString(),
    students: { total: students.length, onboarded, placed: placedStudents.size, applied: appliedStudents.size, placementRate: students.length ? Math.round((placedStudents.size / students.length) * 100) : null },
    drives: { published: published.length, open: published.filter((d) => { const dl = deadlineOf(d); return dl === null || dl >= now; }).length, drafts: drives.filter((d) => d.status === "draft").length },
    offers: { total: stageCount(PLACED), accepted: accepted.length, averageCtcLpa: avg(accepted), highestCtcLpa: accepted.length ? Math.max(...accepted) : null },
    funnel,
    weekly,
    perDrive,
    byBranch,
    cgpaBands: { bands, unconfirmed: students.length - confirmed.length },
    skillTiers: tiers,
    roadmaps: { withRoadmap: roadmapPercents.length, averagePercent: roadmapPercents.length ? Math.round(roadmapPercents.reduce((a, b) => a + b, 0) / roadmapPercents.length) : null },
    reviewQueue: {
      applicationsAwaiting: own.filter((a) => a.stage === "applied").length,
      pendingSignoffs: signoffs.filter((s) => s.status === "pending").length,
      pendingAppeals: appeals.filter((a) => a.status === "pending").length,
      academicsToConfirm: students.length - confirmed.length,
    },
    email: { sent: jobs.filter((j) => j.status === "sent").length, failed: jobs.filter((j) => j.status === "failed").length, queued: jobs.filter((j) => j.status === "queued" || j.status === "processing").length },
    source: `Counted from ${students.length} student(s), ${published.length} published drive(s) and ${own.length} application(s) at your college. No outside data.`,
  });
});
