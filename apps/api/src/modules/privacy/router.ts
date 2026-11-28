import { Router } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import { Application, AuditLog, Decision, InterviewSlot, MockAttempt, Profile, ResumeFile, Roadmap, User } from "../../db/models";
import { COOKIE_NAME, requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError } from "../../util/errors";
import { append } from "../audit/audit";

/** DPDP kit for students: what is used and why, a full data export, and erasure of personal data. */
export const privacyRouter = Router();
privacyRouter.use("/me", requireAuth, requireRole("student"));

export const PURPOSES = [
  { id: "profile", label: "Keep the profile you build (details, resume, skills, projects, achievements)", basis: "Your input", required: true },
  { id: "github_selected", label: "Read ONLY the GitHub repositories you select, after you confirm them", basis: "Your consent", required: false },
  { id: "eligibility", label: "Check drive eligibility with your officer-confirmed CGPA and backlogs", basis: "Placement process", required: true },
  { id: "officer_review", label: "Let Placement Officers at your college see your profile and resume to run drives", basis: "Placement process", required: true },
  { id: "practice", label: "Use mock assessment results to improve your roadmap. They never decide eligibility", basis: "Legitimate support", required: false },
] as const;

privacyRouter.get("/me/purposes", (_req, res) => {
  res.json({ purposes: PURPOSES });
});

privacyRouter.get("/me/export", async (req, res) => {
  const uid = new Types.ObjectId(req.user!.id);
  const [user, profile, roadmap, decisions, applications, slots, mocks, audit] = await Promise.all([
    User.findById(uid).select("-passwordHash -githubTokenEnc").lean(),
    Profile.findOne({ userId: uid }).lean(),
    Roadmap.findOne({ userId: uid }).lean(),
    Decision.find({ userId: uid }).lean(),
    Application.find({ userId: uid }).lean(),
    InterviewSlot.find({ userId: uid }).lean(),
    MockAttempt.find({ userId: uid }).lean(),
    AuditLog.find({ actor: String(uid) }).select("seq action createdAt").lean(),
  ]);
  const resume = profile?.resume ? { ...profile.resume, note: "The PDF itself can be downloaded from your profile" } : null;
  await append(req.user!.id, "privacy.exported", {});
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Content-Disposition", 'attachment; filename="my-praman-data.json"');
  res.send(
    JSON.stringify(
      { exportedAt: new Date().toISOString(), purposes: PURPOSES, account: user, profile: profile ? { ...profile, resume } : null, roadmap, decisions, applications, interviews: slots, practiceAttempts: mocks, activityLog: audit },
      null,
      2,
    ),
  );
});

privacyRouter.post("/me/erase", async (req, res) => {
  z.object({ confirm: z.literal("ERASE") }).parse(req.body);
  const uid = new Types.ObjectId(req.user!.id);
  const user = await User.findById(uid);
  if (!user) throw new AppError(404, "not_found", "User not found");
  const counts = {
    profile: (await Profile.deleteMany({ userId: uid })).deletedCount,
    resume: (await ResumeFile.deleteMany({ userId: uid })).deletedCount,
    roadmap: (await Roadmap.deleteMany({ userId: uid })).deletedCount,
    mockAttempts: (await MockAttempt.deleteMany({ userId: uid })).deletedCount,
    interviews: (await InterviewSlot.deleteMany({ userId: uid })).deletedCount,
    applications: (await Application.deleteMany({ userId: uid })).deletedCount,
  };
  // The user row stays as an anonymous shell so past Decisions (and the decision history) remain replayable.
  user.name = "Erased student";
  user.erasedAt = new Date();
  user.consentRevokedAt = new Date();
  for (const f of ["targetRole", "targetRoleId", "email", "collegeEmail", "githubLogin", "githubId", "githubTokenEnc", "cgpa", "backlogs", "selfCgpa", "selfBacklogs", "branch", "gradYear", "consentAt", "passwordHash"] as const) {
    user.set(f, undefined);
  }
  await user.save();
  await append(req.user!.id, "privacy.erased", counts);
  res.clearCookie(COOKIE_NAME);
  res.json({ erased: true, counts });
});
