import { deleteRecordingsForUser } from "../aimock/recording";
import { Router } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import { Application, AuditLog, Decision, AiMockChallenge, AiMockEvaluation, AiMockMessage, AiMockQuestion, AiMockReport, AiMockResponse, AiMockSession, AiMockSubmission, EmailJob, InterviewSlot, MockAttempt, Profile, ResumeFile, Roadmap, User } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { revokeAllAuth } from "../auth/identity";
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
  { id: "mock_summary", label: "Show placement officers a summary of your latest mock interview (off unless you switch it on)", basis: "Your consent", required: false },
  { id: "practice", label: "Use mock assessment results to improve your roadmap. They never decide eligibility", basis: "Legitimate support", required: false },
] as const;

privacyRouter.get("/me/purposes", (_req, res) => {
  res.json({ purposes: PURPOSES });
});

privacyRouter.put("/me/mock-share", async (req, res) => {
  const { share } = z.object({ share: z.boolean() }).parse(req.body);
  await User.updateOne({ _id: new Types.ObjectId(req.user!.id) }, { $set: { shareMockSummary: share } });
  await append(req.user!.id, share ? "mock_share.on" : "mock_share.off", {});
  res.json({ share });
});

privacyRouter.get("/me/mock-share", async (req, res) => {
  const u = await User.findById(req.user!.id).lean();
  res.json({ share: Boolean(u?.shareMockSummary) });
});

privacyRouter.get("/me/export", async (req, res) => {
  const uid = new Types.ObjectId(req.user!.id);
  const [user, profile, roadmap, decisions, applications, slots, mocks, aiMock, audit, emails] = await Promise.all([
    User.findById(uid).select("-passwordHash -githubTokenEnc").lean(),
    Profile.findOne({ userId: uid }).lean(),
    Roadmap.findOne({ userId: uid }).lean(),
    Decision.find({ userId: uid }).lean(),
    Application.find({ userId: uid }).lean(),
    InterviewSlot.find({ userId: uid }).lean(),
    MockAttempt.find({ userId: uid }).lean(),
    exportAiMock(uid),
    AuditLog.find({ actor: String(uid) }).select("seq action createdAt").lean(),
    EmailJob.find({ studentId: uid }).select("driveId templateType status sentAt createdAt").lean(),
  ]);
  const resume = profile?.resume ? { ...profile.resume, note: "The PDF itself can be downloaded from your profile" } : null;
  await append(req.user!.id, "privacy.exported", {});
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Content-Disposition", 'attachment; filename="my-praman-data.json"');
  res.send(
    JSON.stringify(
      { exportedAt: new Date().toISOString(), purposes: PURPOSES, account: user, profile: profile ? { ...profile, resume } : null, roadmap, decisions, applications, interviews: slots, practiceAttempts: mocks, aiMockInterviews: aiMock, activityLog: audit, emails },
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
    aiMockInterviews: await eraseAiMock(uid),
    interviews: (await InterviewSlot.deleteMany({ userId: uid })).deletedCount,
    applications: (await Application.deleteMany({ userId: uid })).deletedCount,
    emailsDropped: await eraseEmailJobs(uid),
  };
  // The user row stays as an anonymous shell so past Decisions (and the decision history) remain replayable.
  user.name = "Erased student";
  user.erasedAt = new Date();
  user.consentRevokedAt = new Date();
  // Better Auth keeps a non-sparse unique index on users.email, so an erased row needs a unique placeholder instead of no email.
  user.email = `erased-${String(user._id)}@erased.invalid`;
  for (const f of ["targetRole", "targetRoleId", "collegeEmail", "githubLogin", "githubId", "githubTokenEnc", "cgpa", "backlogs", "selfCgpa", "selfBacklogs", "branch", "gradYear", "consentAt", "passwordHash"] as const) {
    user.set(f, undefined);
  }
  await user.save();
  await revokeAllAuth(req.user!.id); // every session and linked account (GitHub token included); the browser cookie then fails on its next request
  await append(req.user!.id, "privacy.erased", counts);
  res.json({ erased: true, counts });
});

/** Everything the AI Mock Interview stored about a student, answer keys and hidden tests excluded (they are not the student's data). */
async function exportAiMock(uid: Types.ObjectId) {
  const [sessions, questions, responses, challenges, submissions, messages, evaluations, reports] = await Promise.all([
    AiMockSession.find({ userId: uid }).select("-context").lean(),
    AiMockQuestion.find({ userId: uid }).select("-correctIndex -explanation").lean(),
    AiMockResponse.find({ userId: uid }).lean(),
    AiMockChallenge.find({ userId: uid }).select("-hiddenTests -referenceSolution").lean(),
    AiMockSubmission.find({ userId: uid }).lean(),
    AiMockMessage.find({ userId: uid }).sort({ sessionId: 1, seq: 1 }).lean(),
    AiMockEvaluation.find({ userId: uid }).lean(),
    AiMockReport.find({ userId: uid }).lean(),
  ]);
  return { sessions, questions, responses, challenges, submissions, transcripts: messages, evaluations, reports };
}

/** Mail that has not gone out is dropped; the address is blanked on mail that did, keeping only that it was sent. */
async function eraseEmailJobs(uid: Types.ObjectId): Promise<number> {
  const dropped = (await EmailJob.deleteMany({ studentId: uid, status: { $in: ["queued", "failed"] } })).deletedCount;
  await EmailJob.updateMany({ studentId: uid }, { $set: { to: "" } });
  return dropped;
}

async function eraseAiMock(uid: Types.ObjectId): Promise<number> {
  await deleteRecordingsForUser(String(uid)); // audio in GridFS is not a Mongoose model, so it is removed explicitly
  const models = [AiMockQuestion, AiMockResponse, AiMockChallenge, AiMockSubmission, AiMockMessage, AiMockEvaluation, AiMockReport] as const;
  for (const m of models) await (m as unknown as { deleteMany: (f: object) => Promise<unknown> }).deleteMany({ userId: uid });
  return (await AiMockSession.deleteMany({ userId: uid })).deletedCount;
}
