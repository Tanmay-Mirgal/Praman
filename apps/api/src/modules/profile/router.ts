import express, { Router } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import { extractPdfText } from "./pdfText";
import { parseResume, quickResume } from "./resumeParse";
import {
  ONBOARDING_STEP_COUNT,
  SKILL_BUNDLES,
  evidenceExpiry,
  normSkill,
  achievementsSchema,
  basicsSchema,
  canonicalLabel,
  categoryOf,
  projectsSchema,
  roleSkills,
  skillsSchema,
  sameSkill,
} from "@praman/shared";
import { AuditLog, ResumeFile, Roadmap, User } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError, notFound } from "../../util/errors";
import { append } from "../audit/audit";
import { makeOctokit } from "../github/octokit";
import { githubIdentity } from "../github/token";
import { isGithubUrl, parseRepoRef, validateAndAnalyse } from "../github/service";
import { basicsComplete, currentStep, ensureProfile, loadSkillViews, markStep } from "./service";

export const profileRouter = Router();
profileRouter.use("/me", requireAuth, requireRole("student"));

const MAX_PDF = 5 * 1024 * 1024;

type ProfileDoc = Awaited<ReturnType<typeof ensureProfile>>;

export async function buildProfileView(userId: string) {
  const [user, profile] = await Promise.all([User.findById(userId).lean(), ensureProfile(userId)]);
  if (!user) throw notFound("User");
  const roadmap = await Roadmap.findOne({ userId: user._id }).select("status").lean();
  const step = currentStep(user, profile);
  const views = await loadSkillViews(userId, profile);
  // Readiness = share of the target role's core skills that are Verified. Claims and in-progress skills do not count.
  const core = user.targetRole ? roleSkills(user.targetRole) : [];
  const isVerified = (skill: string) => views.some((v) => sameSkill(v.name, skill) && v.status === "verified");
  const verifiedCore = core.filter(isVerified).length;
  const readiness = {
    percent: core.length ? Math.round((verifiedCore / core.length) * 100) : 0,
    verified: verifiedCore,
    projectBacked: core.filter((c) => views.some((v) => sameSkill(v.name, c) && v.tier === "project_backed")).length,
    total: core.length,
    next: core.find((s) => !isVerified(s)) ?? null,
  };
  return {
    user: {
      id: user._id,
      name: user.name,
      email: user.email ?? null,
      collegeEmail: user.collegeEmail ?? null,
      branch: user.branch ?? null,
      gradYear: user.gradYear ?? null,
      targetRole: user.targetRole ?? null,
      githubLogin: user.githubLogin ?? null,
      academics: {
        // Student-entered and officer-confirmed values are always kept apart.
        entered: { cgpa: user.selfCgpa ?? null, backlogs: user.selfBacklogs ?? null },
        confirmed: user.academicConfirmedAt ? { cgpa: user.cgpa ?? null, backlogs: user.backlogs ?? null, at: user.academicConfirmedAt } : null,
      },
    },
    onboarding: { step, done: Boolean(user.onboardingDone), stepsDone: profile.stepsDone, total: ONBOARDING_STEP_COUNT, roadmapStatus: roadmap?.status ?? null },
    resume: profile.resume
      ? {
          filename: profile.resume.filename,
          size: profile.resume.size,
          uploadedAt: profile.resume.uploadedAt,
          extraction: profile.resume.extraction,
        }
      : null,
    skills: views,
    readiness,
    projects: profile.projects.map((p) => ({
      id: String(p._id),
      title: p.title,
      description: p.description,
      contribution: p.contribution,
      skills: p.skills,
      link: p.link,
      origin: p.origin,
      repo: p.repo
        ? {
            fullName: p.repo.fullName,
            url: p.repo.url,
            description: p.repo.description,
            language: p.repo.language,
            languages: p.repo.languages,
            detectedSkills: p.repo.detectedSkills,
          }
        : null,
    })),
    achievements: profile.achievements.map((a) => ({
      id: String(a._id),
      kind: a.kind,
      title: a.title,
      organization: a.organization,
      date: a.date,
      description: a.description,
      link: a.link,
      skills: a.skills,
    })),
  };
}

/** Skills whose proof has lapsed or lapses within 30 days, with the quickest way to refresh each. Bundles are offered when two or more due skills share one. */
profileRouter.get("/me/skills/refresh-plan", async (req, res) => {
  const views = await loadSkillViews(req.user!.id, await ensureProfile(req.user!.id));
  const due = views
    .filter((v) => v.proof.state === "expired" || v.proof.state === "expiring")
    .map((v) => ({ skill: v.name, state: v.proof.state as "expired" | "expiring", expiresAt: v.proof.expiresAt! }));
  for (const d of due.filter((x) => x.state === "expired")) {
    const subject = `skill:${normSkill(d.skill)}`;
    // One entry each time a proof lapses, never one per read.
    if (!(await AuditLog.exists({ actor: req.user!.id, action: "skill.expired", subject, "payload.expiresAt": d.expiresAt }))) await append(req.user!.id, "skill.expired", { skill: d.skill, expiresAt: d.expiresAt }, subject);
  }
  const items = due.map((d) => {
    const best = SKILL_BUNDLES.map((b) => ({ id: b.id, n: due.filter((x) => b.skills.some((bs) => sameSkill(bs, x.skill))).length, has: b.skills.some((bs) => sameSkill(bs, d.skill)) }))
      .filter((b) => b.has)
      .sort((a, b) => b.n - a.n)[0];
    return { ...d, route: best && best.n >= 2 ? { kind: "bundle" as const, id: best.id } : { kind: "skill_test" as const, id: d.skill } };
  });
  res.json({ items });
});

/** Audit actions that belong on a skill's timeline: the key the web app reads and the sentence it shows. */
const HISTORY: Record<string, { key: string; label: string }> = {
  "signoff.requested": { key: "signoff_requested", label: "You asked a placement officer to sign this off" },
  "signoff.withdrawn": { key: "signoff_withdrawn", label: "You withdrew your sign-off request" },
  "signoff.approved": { key: "signoff_approved", label: "A placement officer approved your sign-off request" },
  "signoff.declined": { key: "signoff_declined", label: "A placement officer declined your sign-off request" },
  "skill.confirmed": { key: "confirmed", label: "A placement officer confirmed this skill" },
  "skill.confirmation_removed": { key: "confirmation_removed", label: "A placement officer removed their confirmation" },
};
const SOURCE_WORD: Record<string, string> = { skill_test: "Skill test", bundle_assessment: "Stack assessment", drive_qualifier: "Drive qualifier", mock_assessment: "Mock practice", mock_interview: "Mock interview", officer_confirmation: "Officer confirmation", github_project: "GitHub project", roadmap_project: "Roadmap project" };

/** The life of one skill's proof, oldest first: proofs added, lapsed and renewed, and sign-off activity. Only this student's own events. */
profileRouter.get("/me/skills/:name/history", async (req, res) => {
  const name = req.params.name;
  const view = (await loadSkillViews(req.user!.id, await ensureProfile(req.user!.id))).find((v) => sameSkill(v.name, name));
  const events: Array<{ at: string; action: string; label: string }> = [];
  const rows = await AuditLog.find({ subject: `skill:${normSkill(name)}`, action: { $in: Object.keys(HISTORY) }, $or: [{ actor: req.user!.id }, { "payload.studentId": req.user!.id }] }).sort({ seq: 1 }).lean();
  // Confirmations made since the audit subject existed are listed from the audit log (so a later removal still shows them); older ones come from the evidence.
  const confirmationsLogged = rows.some((r) => r.action === "skill.confirmed");
  for (const e of view?.evidences ?? []) {
    if (!e.verifiedAt || (confirmationsLogged && e.source === "officer_confirmation")) continue; // undated proof has no place on a timeline
    events.push({ at: e.verifiedAt, action: "proof_added", label: `${SOURCE_WORD[e.source] ?? e.source}: ${e.label}` });
    const lapse = evidenceExpiry(e);
    if (e.expired && lapse) events.push({ at: lapse.toISOString(), action: "proof_expired", label: `${SOURCE_WORD[e.source] ?? e.source} proof expired after a year` });
  }
  for (const r of rows) events.push({ at: new Date((r as unknown as { createdAt: Date }).createdAt).toISOString(), action: HISTORY[r.action].key, label: HISTORY[r.action].label });
  res.json({ events: events.sort((a, b) => a.at.localeCompare(b.at)) });
});

profileRouter.get("/me/profile", async (req, res) => {
  res.json(await buildProfileView(req.user!.id));
});

profileRouter.put("/me/profile/basics", async (req, res) => {
  const b = basicsSchema.parse(req.body);
  const user = await User.findById(req.user!.id);
  if (!user) throw notFound("User");
  user.name = b.name;
  user.collegeEmail = b.collegeEmail;
  user.branch = b.branch;
  user.gradYear = b.gradYear;
  user.targetRole = b.targetRole;
  // Entered values are stored separately; only an officer can confirm them.
  user.selfCgpa = b.cgpa ?? undefined;
  user.selfBacklogs = b.backlogs ?? undefined;
  await user.save();
  await markStep(await ensureProfile(user._id), 1);
  await append(req.user!.id, "profile.basics_saved", { targetRole: b.targetRole });
  res.json(await buildProfileView(req.user!.id));
});

profileRouter.put("/me/profile/skills", async (req, res) => {
  const { skills } = skillsSchema.parse(req.body);
  const profile = await ensureProfile(req.user!.id);
  const seen: typeof skills = [];
  for (const s of skills) {
    const name = canonicalLabel(s.name);
    if (!seen.some((x) => sameSkill(x.name, name))) seen.push({ name, category: s.category ?? categoryOf(name) });
  }
  const old = new Map(profile.skills.map((s) => [s.name.toLowerCase(), s.addedAt]));
  profile.set(
    "skills",
    seen.map((s) => ({ name: s.name, category: s.category, addedAt: old.get(s.name.toLowerCase()) ?? new Date() })),
  );
  // Officer confirmations only make sense for skills the student still lists.
  profile.set(
    "confirmations",
    profile.confirmations.filter((c) => seen.some((s) => sameSkill(s.name, c.skill ?? ""))),
  );
  await profile.save();
  await markStep(profile, 3);
  res.json(await buildProfileView(req.user!.id));
});

/** Attaches a validated repository to a project document. */
async function attachRepo(req: express.Request, profile: ProfileDoc, project: ProfileDoc["projects"][number], url: string) {
  const ref = parseRepoRef(url);
  if (!ref) throw new AppError(400, "bad_repo_url", "That GitHub link does not point at a repository (use github.com/owner/repo)");
  const identity = await githubIdentity(req);
  if (!identity) {
    throw new AppError(400, "github_not_connected", "Connect GitHub to add a repository link, or use a demo link that is not a GitHub repository");
  }
  const analysed = await validateAndAnalyse(makeOctokit(identity.token), identity.login, ref);
  if (profile.projects.some((p) => p !== project && p.repo?.fullName.toLowerCase() === analysed.fullName.toLowerCase())) {
    throw new AppError(409, "repo_already_added", `${analysed.fullName} is already attached to another project`);
  }
  project.set("repo", { ...analysed, importedAt: new Date() });
  project.link = analysed.url;
}

profileRouter.put("/me/profile/projects", async (req, res) => {
  const { projects } = projectsSchema.parse(req.body);
  const profile = await ensureProfile(req.user!.id);
  const existing = new Map(profile.projects.map((p) => [String(p._id), p]));
  const next: ProfileDoc["projects"][number][] = [];
  for (const input of projects) {
    const prev = input.id ? existing.get(input.id) : undefined;
    const doc = prev ?? (profile.projects.create({ title: input.title }) as ProfileDoc["projects"][number]);
    doc.title = input.title;
    doc.description = input.description;
    doc.contribution = input.contribution;
    doc.skills = input.skills.map(canonicalLabel);
    const linkChanged = (prev?.link ?? "") !== input.link;
    if (!prev?.repo) doc.link = input.link;
    next.push(doc);
    // A GitHub repository link is never trusted as typed: it gets the same server-side validation as the picker.
    if (input.link && isGithubUrl(input.link) && (linkChanged || !prev?.repo)) {
      if (prev?.repo && !linkChanged) continue;
      await attachRepo(req, profile, doc, input.link);
    }
  }
  profile.set("projects", next);
  await profile.save();
  await markStep(profile, 4);
  await append(req.user!.id, "profile.projects_saved", { count: next.length });
  res.json(await buildProfileView(req.user!.id));
});

profileRouter.put("/me/profile/achievements", async (req, res) => {
  const { achievements } = achievementsSchema.parse(req.body);
  const profile = await ensureProfile(req.user!.id);
  profile.set(
    "achievements",
    achievements.map((a) => ({ ...(a.id && Types.ObjectId.isValid(a.id) ? { _id: a.id } : {}), ...a, id: undefined, skills: a.skills.map(canonicalLabel) })),
  );
  await profile.save();
  await markStep(profile, 5);
  res.json(await buildProfileView(req.user!.id));
});

profileRouter.post("/me/onboarding/step", async (req, res) => {
  const { step } = z.object({ step: z.number().int().min(1).max(6) }).parse(req.body);
  const user = await User.findById(req.user!.id).lean();
  if (!user) throw notFound("User");
  if (step > 1 && !basicsComplete(user)) throw new AppError(409, "basics_missing", "Finish step 1 first");
  await markStep(await ensureProfile(req.user!.id), step);
  res.json(await buildProfileView(req.user!.id));
});

// Lets a student skip the roadmap step after a failure; the saved profile is untouched and the dashboard offers a retry.
profileRouter.post("/me/onboarding/finish", async (req, res) => {
  await User.updateOne({ _id: req.user!.id }, { $set: { onboardingDone: true } });
  res.json(await buildProfileView(req.user!.id));
});

// ---- resume (private: owner and same-college officers only) ----

profileRouter.post("/me/resume", express.raw({ type: "application/pdf", limit: MAX_PDF + 1024 }), async (req, res) => {
  const body = req.body as Buffer | undefined;
  if (!Buffer.isBuffer(body) || body.length === 0) throw new AppError(400, "pdf_required", "Upload a PDF file");
  if (body.length > MAX_PDF) throw new AppError(413, "pdf_too_large", "The PDF must be under 5 MB");
  if (body.subarray(0, 5).toString("latin1") !== "%PDF-") throw new AppError(400, "not_a_pdf", "That file is not a PDF");
  const rawName = String(req.header("x-filename") ?? "resume.pdf");
  const filename = decodeURIComponent(rawName).replace(/[^\w.\- ()]/g, "_").slice(0, 120) || "resume.pdf";

  // The file is kept even if text extraction fails, so the student can still enter everything by hand.
  let text = "";
  let extraction: "ok" | "empty" | "failed" = "ok";
  try {
    text = (await extractPdfText(new Uint8Array(body))).trim(); // copy: pdf.js may detach the buffer
    if (!text) extraction = "empty";
  } catch (e) {
    console.warn("[resume] text extraction failed:", e instanceof Error ? e.message : e);
    extraction = "failed";
  }
  const uid = new Types.ObjectId(req.user!.id);
  await ResumeFile.updateOne({ userId: uid }, { $set: { filename, size: body.length, data: body } }, { upsert: true });
  const profile = await ensureProfile(uid);
  profile.set("resume", { filename, size: body.length, uploadedAt: new Date(), extraction, text: text.slice(0, 60000) });
  await profile.save();
  await append(req.user!.id, "resume.uploaded", { size: body.length, extraction });
  // Start reading the resume now so the suggestions are ready (and cached) by the time the student reaches those steps.
  if (extraction === "ok") void parseResume(text.slice(0, 60000)).catch(() => undefined);
  res.status(201).json({ resume: { filename, size: body.length, extraction } });
});

profileRouter.get("/me/resume/file", async (req, res) => {
  const f = await ResumeFile.findOne({ userId: new Types.ObjectId(req.user!.id) });
  if (!f) throw notFound("Resume");
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `${req.query.download ? "attachment" : "inline"}; filename="${f.filename}"`);
  res.setHeader("Cache-Control", "private, no-store");
  res.send(f.data);
});

profileRouter.delete("/me/resume", async (req, res) => {
  const uid = new Types.ObjectId(req.user!.id);
  await ResumeFile.deleteOne({ userId: uid });
  const profile = await ensureProfile(uid);
  profile.set("resume", undefined);
  await profile.save();
  await append(req.user!.id, "resume.removed", {});
  res.json({ ok: true });
});

// Suggestions are never saved automatically: the wizard shows them and the student edits or drops each one.
profileRouter.get("/me/resume/suggestions", async (req, res) => {
  const profile = await ensureProfile(req.user!.id);
  const r = profile.resume;
  if (!r) return res.json({ available: false, reason: "no_resume", skills: [], projects: [], achievements: [] });
  if (r.extraction !== "ok" || !r.text) {
    return res.json({ available: false, reason: r.extraction ?? "failed", skills: [], projects: [], achievements: [] });
  }
  res.json({ available: true, ...quickResume(r.text) });
});
