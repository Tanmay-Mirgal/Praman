import { Router } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import {
  Appeal,
  Application,
  Attestation,
  AuditLog,
  Decision,
  Evidence,
  MockAttempt,
  StudentSkill,
  User,
  VerifiableCredential,
  VivaSession,
} from "../../db/models";
import { COOKIE_NAME, requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError } from "../../util/errors";
import { append } from "../audit/audit";

/** DPDP kit for students: purposes, a full data export, and erasure of personal data. */
export const privacyRouter = Router();
privacyRouter.use(requireAuth);

export const PURPOSES = [
  { id: "github_evidence", label: "Read your public GitHub repos to link skill evidence", basis: "Your consent", required: true, withdraw: "Revoke consent on the Privacy page" },
  { id: "eligibility", label: "Check eligibility for placement drives with your CGPA and backlogs", basis: "Placement process", required: true, withdraw: "Contact your placement officer" },
  { id: "recruiter_visibility", label: "Show verified skills to recruiters (no CGPA, no gender, no category)", basis: "Placement process", required: false, withdraw: "Erase your account" },
  { id: "practice_and_support", label: "Mock drive results and at-risk support, used only to help you", basis: "Legitimate support", required: false, withdraw: "Erase your account" },
  { id: "public_proof", label: "Public signed proof for a skill you choose", basis: "Your opt-in, per skill", required: false, withdraw: "Revoke the proof on your skills page" },
] as const;

privacyRouter.get("/me/purposes", requireRole("student"), (_req, res) => {
  res.json({ purposes: PURPOSES });
});

privacyRouter.get("/me/export", requireRole("student"), async (req, res) => {
  const uid = new Types.ObjectId(req.user!.id);
  const user = await User.findById(uid).select("-passwordHash -githubTokenEnc").lean();
  const skills = await StudentSkill.find({ userId: uid }).lean();
  const [evidence, attestations, decisions, appeals, applications, mocks, vivas, credentials, audit] = await Promise.all([
    Evidence.find({ userId: uid }).lean(),
    Attestation.find({ studentSkillId: { $in: skills.map((s) => s._id) } }).lean(),
    Decision.find({ userId: uid }).lean(),
    Appeal.find({ userId: uid }).lean(),
    Application.find({ userId: uid }).lean(),
    MockAttempt.find({ userId: uid }).lean(),
    VivaSession.find({ userId: uid }).lean(),
    VerifiableCredential.find({ userId: uid }).lean(),
    AuditLog.find({ actor: String(uid) }).select("seq action createdAt").lean(),
  ]);
  await append(req.user!.id, "privacy.exported", { skills: skills.length });
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Content-Disposition", 'attachment; filename="my-praman-data.json"');
  res.send(
    JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        purposes: PURPOSES,
        profile: user,
        skills,
        evidence,
        attestations,
        decisions,
        appeals,
        applications,
        mockDriveAttempts: mocks,
        vivaSessions: vivas,
        publicProofs: credentials,
        activityLog: audit,
      },
      null,
      2,
    ),
  );
});

privacyRouter.post("/me/erase", requireRole("student"), async (req, res) => {
  z.object({ confirm: z.literal("ERASE") }).parse(req.body);
  const uid = new Types.ObjectId(req.user!.id);
  const user = await User.findById(uid);
  if (!user) throw new AppError(404, "not_found", "User not found");

  const skills = await StudentSkill.find({ userId: uid }).select("_id").lean();
  const counts = {
    skills: (await StudentSkill.deleteMany({ userId: uid })).deletedCount,
    evidence: (await Evidence.deleteMany({ userId: uid })).deletedCount,
    attestations: (await Attestation.deleteMany({ studentSkillId: { $in: skills.map((s) => s._id) } })).deletedCount,
    vivaSessions: (await VivaSession.deleteMany({ userId: uid })).deletedCount,
    mockAttempts: (await MockAttempt.deleteMany({ userId: uid })).deletedCount,
    applications: (await Application.deleteMany({ userId: uid })).deletedCount,
    proofs: (await VerifiableCredential.deleteMany({ userId: uid })).deletedCount,
  };
  // The user row stays as an anonymous shell so past Decisions (and the audit chain) remain replayable.
  user.name = "Erased student";
  user.erasedAt = new Date();
  user.consentRevokedAt = new Date();
  for (const f of ["targetRoleId", "mentorId", "atRiskConfirmedAt", "email", "githubLogin", "githubId", "githubTokenEnc", "gender", "category", "cgpa", "backlogs", "branch", "consentAt", "passwordHash"] as const) {
    user.set(f, undefined);
  }
  await user.save();
  await append(req.user!.id, "privacy.erased", counts);
  res.clearCookie(COOKIE_NAME);
  res.json({ erased: true, counts });
});
