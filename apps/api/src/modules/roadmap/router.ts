import { Router } from "express";
import { z } from "zod";
import { Types } from "mongoose";
import {
  buildLedger,
  canonicalLabel,
  categoryOf,
  milestoneProofRule,
  prioritiseMilestones,
  curatedResources,
  defaultTopics,
  normSkill,
  searchResource,
  topicKey,
  type ResourceKind,
  profileFingerprint,
  sameSkill,
  type EvidenceState,
  type RoadmapContext,
} from "@praman/shared";
import { AiMockReport, AiMockSession, Drive, Roadmap, User } from "../../db/models";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError, notFound } from "../../util/errors";
import { generateJson, hasLiveModel } from "../../ai/nvidia";
import { config } from "../../config";
import { resourcesPrompt, roadmapPrompt } from "../../ai/prompts";
import { append } from "../audit/audit";
import { assessmentsFor, ensureProfile, skillViews } from "../profile/service";

import { publishedDemand } from "../cohort/service";
import { loadStudentContext } from "../drives/matching";
import { makeOctokit } from "../github/octokit";
import { parseRepoRef, validateAndAnalyse } from "../github/service";
import { githubIdentity } from "../github/token";
export { publishedDemand };

export async function buildRoadmapContext(userId: string): Promise<RoadmapContext> {
  const uid = new Types.ObjectId(userId);
  const [user, profile, assessments, latest, demand] = await Promise.all([
    User.findById(uid).lean(),
    ensureProfile(uid),
    assessmentsFor(uid),
    AiMockSession.findOne({ userId: uid, state: "COMPLETED" }).sort({ completedAt: -1 }).lean(),
    publishedDemand(),
  ]);
  if (!user?.targetRole) throw new AppError(409, "no_target_role", "Choose a target role first");
  const rep = latest ? await AiMockReport.findOne({ sessionId: latest._id }).lean() : null;
  const sum = (rep?.data as { summary?: { overall: number | null; weakest: string[] } } | undefined)?.summary;
  const report = sum && sum.overall !== null ? { percent: sum.overall, weakTopics: sum.weakest } : undefined;
  const attemptNo = latest ? await AiMockSession.countDocuments({ userId: uid, state: "COMPLETED" }) : 1;
  return {
    targetRole: user.targetRole,
    skills: skillViews(profile, assessments),
    projects: profile.projects.map((p) => ({ title: p.title, description: p.description, contribution: p.contribution, skills: p.skills })),
    achievements: profile.achievements.map((a) => ({ title: a.title, kind: a.kind, skills: a.skills })),
    mock: report && latest ? { percent: report.percent, weakTopics: report.weakTopics, attemptNo } : null,
    driveDemand: demand.skills.slice(0, 8).map((s) => ({ skill: s.skill, drives: s.drives, total: demand.total })),
  };
}

const aiSchema = z.object({
  summary: z.string().max(600).default(""),
  milestones: z
    .array(
      z.object({
        skill: z.string().min(1).max(60),
        whyItMatters: z.string().min(1).max(700),
        evidenceIds: z.array(z.string()).max(10).default([]),
        taskTitle: z.string().min(1).max(300),
        deliverable: z.string().min(1).max(300),
        completionCheck: z.string().min(1).max(300),
      }),
    )
    .min(1)
    .max(9),
});

function evidenceStateOf(ctx: RoadmapContext, skill: string): EvidenceState {
  const held = ctx.skills.find((s) => sameSkill(s.name, skill));
  if (!held) return "no_evidence_yet";
  return held.status === "self_declared" ? "self_declared" : "has_evidence";
}

/** Must-have skills of open drives that the student has not verified, most-asked first. */
async function openDriveGaps(uid: Types.ObjectId): Promise<string[]> {
  const [drives, ctx] = await Promise.all([Drive.find({ status: "published" }).lean(), loadStudentContext(uid)]);
  const now = Date.now();
  const counts = new Map<string, { skill: string; n: number }>();
  for (const d of drives) {
    const dl = d.deadline ?? d.date ?? null;
    if (dl && new Date(dl).getTime() < now) continue;
    for (const skill of d.requiredSkills) {
      if (ctx.views.some((v) => sameSkill(v.name, skill) && v.tier === "verified")) continue;
      const key = normSkill(skill);
      counts.set(key, { skill, n: (counts.get(key)?.n ?? 0) + 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.n - a.n).map((c) => c.skill);
}

export async function generateRoadmapFor(userId: string) {
  const uid = new Types.ObjectId(userId);
  const ctx = await buildRoadmapContext(userId);
  const ledger = buildLedger(ctx);
  const prior = await Roadmap.findOne({ userId: uid });

  let ai;
  try {
    ai = await generateJson("roadmap", roadmapPrompt(ctx.targetRole, ledger, ctx.skills.map((s) => s.name)), aiSchema, { roadmapCtx: ctx });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Roadmap generation failed";
    // A failure never touches the saved profile and never wipes an existing roadmap.
    if (!prior) await Roadmap.create({ userId: uid, status: "failed", error: message, targetRole: ctx.targetRole, milestones: [] });
    else if (prior.status === "failed") {
      prior.error = message;
      await prior.save();
    }
    throw e;
  }

  const byId = new Map(ledger.map((l) => [l.id, l.text]));
  const doneBefore = new Map((prior?.milestones ?? []).filter((m) => m.done).map((m) => [m.key, m.doneAt]));
  const priorTopicDone = new Map<string, boolean>();
  for (const pm of prior?.milestones ?? []) for (const t of pm.topics ?? []) if (t.done) priorTopicDone.set(`${pm.key}:${t.key}`, true);
  const seen = new Set<string>();
  const milestones = ai.data.milestones
    .map((m) => {
      const key = normSkill(m.skill);
      return {
        key,
        skill: m.skill,
        evidenceState: evidenceStateOf(ctx, m.skill),
        whyItMatters: m.whyItMatters,
        // Only ids that exist in this student's evidence ledger survive; anything else is dropped.
        evidenceUsed: [...new Set(m.evidenceIds)].map((id) => byId.get(id)).filter((t): t is string => Boolean(t)),
        task: { title: m.taskTitle, deliverable: m.deliverable },
        completionCheck: m.completionCheck,
        done: doneBefore.has(key),
        doneAt: doneBefore.get(key),
        level: evidenceStateOf(ctx, m.skill) === "has_evidence" ? "deepen" : "beginner",
        // Study outline and fixed learning links are available immediately; the resources agent refines them next.
        topics: defaultTopics(m.skill).map((t) => ({ ...t, done: priorTopicDone.get(`${key}:${t.key}`) ?? false })),
        resources: curatedResources(m.skill),
      };
    })
    .filter((m) => (seen.has(m.key) ? false : (seen.add(m.key), true)));

  // Deterministic order, never the model's: skills open drives need first, then the mock interview's weak topics.
  const order = prioritiseMilestones(await openDriveGaps(uid), ctx.mock?.weakTopics ?? [], milestones.map((m) => m.skill));
  milestones.sort((a, b) => order.indexOf(a.skill) - order.indexOf(b.skill));

  const source = ai.source === "live" ? "ai" : ai.source === "cache" ? "cache" : "template";
  const doc = await Roadmap.findOneAndUpdate(
    { userId: uid },
    {
      $set: {
        status: "ready",
        error: undefined,
        targetRole: ctx.targetRole,
        summary: ai.data.summary,
        source,
        model: ai.model,
        fingerprint: profileFingerprint(ctx),
        milestones,
        resourcesStatus: config.aiCacheOnly || !hasLiveModel() ? "partial" : "pending",
        generatedAt: new Date(),
      },
      $setOnInsert: { userId: uid },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  await User.updateOne({ _id: uid }, { $set: { onboardingDone: true } });
  await append(userId, "roadmap.generated", { source, milestones: milestones.length, preservedDone: milestones.filter((m) => m.done).length });
  if (config.aiCacheOnly || !hasLiveModel()) return doc!;
  // The agent runs in the background so the student sees the roadmap straight away.
  void enrichResources(userId).catch((e) => console.warn("[resources] enrichment failed:", e instanceof Error ? e.message : e));
  return doc!;
}

const KINDS = new Set<ResourceKind>(["video", "course", "docs", "practice", "article"]);
const resourcesSchema = z.object({
  skills: z
    .array(
      z.object({
        skill: z.string().catch(""),
        topics: z.array(z.string()).catch([]),
        resources: z.array(z.object({ title: z.string().catch(""), kind: z.string().catch("article"), provider: z.string().catch("") })).catch([]),
      }),
    )
    .catch([]),
});
type ResourcesOut = z.infer<typeof resourcesSchema>;

/**
 * Resources agent. One model call proposes a study outline and well-known resources per roadmap skill. Names the model
 * is unsure of are not requested, and every suggestion becomes a SEARCH link (never a claimed page). The fixed curated
 * links stay first. A failure leaves the roadmap as it was, with only the fixed links.
 */
export async function enrichResources(userId: string): Promise<void> {
  const uid = new Types.ObjectId(userId);
  const r = await Roadmap.findOne({ userId: uid });
  if (!r || r.status !== "ready") return;
  try {
    const ai = await generateJson(
      "resources",
      resourcesPrompt(r.targetRole ?? "", r.milestones.map((m) => ({ skill: m.skill, task: m.task?.title ?? "", level: m.level ?? "beginner" }))),
      resourcesSchema as z.ZodType<ResourcesOut>,
      {},
    );
    for (const m of r.milestones) {
      const hit = ai.data.skills.find((s) => sameSkill(s.skill, m.skill));
      if (!hit) continue;
      const fresh = await Roadmap.findOne({ userId: uid }, { milestones: { $elemMatch: { _id: m._id } } });
      const doneKeys = new Set((fresh?.milestones[0]?.topics ?? []).filter((t) => t.done).map((t) => t.key));
      const topics = hit.topics
        .map((t) => t.replace(/\s+/g, " ").trim().slice(0, 90))
        .filter((t) => t.length >= 3)
        .slice(0, 6)
        .map((title) => ({ key: topicKey(title), title, done: doneKeys.has(topicKey(title)) }));
      const curated = curatedResources(m.skill);
      const taken = new Set(curated.map((c) => c.title.toLowerCase()));
      const extra = hit.resources
        .filter((x) => x.title.trim().length >= 3 && !taken.has(x.title.trim().toLowerCase()))
        .slice(0, 4)
        .map((x) => searchResource(KINDS.has(x.kind as ResourceKind) ? (x.kind as ResourceKind) : "article", x.title.trim().slice(0, 120), x.provider.trim().slice(0, 60)));
      const set: Record<string, unknown> = { "milestones.$.resources": [...curated, ...extra] };
      if (topics.length >= 3) set["milestones.$.topics"] = topics;
      await Roadmap.updateOne({ userId: uid, "milestones._id": m._id }, { $set: set });
    }
    await Roadmap.updateOne({ userId: uid }, { $set: { resourcesStatus: "ready" } });
  } catch (e) {
    await Roadmap.updateOne({ userId: uid }, { $set: { resourcesStatus: "partial" } });
    throw e;
  }
}

/** Videos and blogs first, no roadmap pages. Roadmaps saved earlier (roadmap links, no videos) are upgraded when read. */
function viewResources(skill: string, stored: ReadonlyArray<{ title?: string | null; url?: string | null; kind?: string | null; provider?: string | null; verified: boolean }>) {
  const keep = stored
    .filter((x) => x.kind !== "roadmap")
    .map((x) => ({ title: x.title ?? "", url: x.url ?? "", kind: (x.kind ?? "article") as ResourceKind, provider: x.provider ?? "", verified: x.verified }));
  if (keep.some((x) => x.kind === "video")) return keep;
  const seen = new Set<string>();
  return [...curatedResources(skill), ...keep].filter((x) => (seen.has(x.url) ? false : (seen.add(x.url), true)));
}

export function roadmapView(r: InstanceType<typeof Roadmap>, currentFingerprint: string | null) {
  const total = r.milestones.length;
  const done = r.milestones.filter((m) => m.done).length;
  const idx = r.milestones.findIndex((m) => !m.done);
  return {
    status: r.status,
    error: r.error ?? null,
    targetRole: r.targetRole,
    summary: r.summary,
    source: r.source,
    generatedAt: r.generatedAt,
    updateAvailable: r.status === "ready" && currentFingerprint !== null && currentFingerprint !== r.fingerprint,
    progress: { done, total, percent: total ? Math.round((done / total) * 100) : 0 },
    resourcesStatus: r.resourcesStatus ?? "partial",
    // Practice items from AI mock interviews. They sit beside the milestones and never change their progress.
    mockPractice: (r.mockPractice ?? []).map((m) => ({ sessionId: String(m.sessionId), at: m.at, overall: m.overall ?? null, weakTopics: m.weakTopics ?? [], nextDifficulty: m.nextDifficulty ?? null, items: (m.items ?? []).map((i) => ({ kind: i.kind, text: i.text })) })).reverse(),
    currentMilestoneId: idx >= 0 ? String(r.milestones[idx]._id) : null,
    milestones: r.milestones.map((m, i) => ({
      id: String(m._id),
      index: i + 1,
      skill: m.skill,
      evidenceState: m.evidenceState,
      whyItMatters: m.whyItMatters,
      evidenceUsed: m.evidenceUsed,
      task: m.task,
      completionCheck: m.completionCheck,
      done: m.done,
      doneAt: m.doneAt ?? null,
      proof: m.proof?.repoFullName ? { kind: m.proof.kind ?? "github", repoFullName: m.proof.repoFullName, at: m.proof.at ?? null } : null,
      level: m.level ?? "beginner",
      topics: (m.topics ?? []).map((t) => ({ key: t.key, title: t.title, done: t.done })),
      resources: viewResources(m.skill, m.resources ?? []),
    })),
  };
}

export const roadmapRouter = Router();
roadmapRouter.use("/me", requireAuth, requireRole("student"));

roadmapRouter.get("/me/roadmap", async (req, res) => {
  const r = await Roadmap.findOne({ userId: new Types.ObjectId(req.user!.id) });
  if (!r) return res.json({ roadmap: null });
  // The resources agent runs in the background. If the server restarted mid-run it can never finish, so stop waiting.
  if (r.resourcesStatus === "pending" && Date.now() - (r.generatedAt ? new Date(r.generatedAt).getTime() : 0) > 2 * 60 * 1000) {
    r.resourcesStatus = "partial";
    await Roadmap.updateOne({ _id: r._id }, { $set: { resourcesStatus: "partial" } });
  }
  let fp: string | null = null;
  try {
    fp = profileFingerprint(await buildRoadmapContext(req.user!.id));
  } catch {
    /* no target role yet */
  }
  res.json({ roadmap: roadmapView(r, fp) });
});

// Explicit action only: the roadmap is saved and never regenerated by loading the dashboard.
roadmapRouter.post("/me/roadmap/generate", async (req, res) => {
  const r = await generateRoadmapFor(req.user!.id);
  res.json({ roadmap: roadmapView(r, profileFingerprint(await buildRoadmapContext(req.user!.id))) });
});

roadmapRouter.patch("/me/roadmap/milestones/:id", async (req, res) => {
  const { done } = z.object({ done: z.boolean() }).parse(req.body);
  const r = await Roadmap.findOne({ userId: new Types.ObjectId(req.user!.id) });
  const m = r?.milestones.id(req.params.id);
  if (!r || !m) throw notFound("Milestone");
  m.done = done;
  m.doneAt = done ? new Date() : undefined;
  await r.save();
  res.json({ roadmap: roadmapView(r, null) });
});

/**
 * Backs a milestone with a repository. The server re-fetches it from GitHub (ownership, not a fork) and applies a fixed
 * rule; only then does the milestone count as done and the skill become project-backed. A tick alone never does.
 */
roadmapRouter.post("/me/roadmap/milestones/:id/proof", async (req, res) => {
  const { repoFullName } = z.object({ repoFullName: z.string().trim().min(3).max(140) }).parse(req.body);
  const r = await Roadmap.findOne({ userId: new Types.ObjectId(req.user!.id) });
  const m = r?.milestones.id(req.params.id);
  if (!r || !m) throw notFound("Milestone");
  const user = await User.findById(req.user!.id).lean();
  const identity = await githubIdentity(req);
  if (!identity) throw new AppError(400, "github_not_connected", "Connect your GitHub account first");
  if (!user?.consentAt || user.consentRevokedAt) throw new AppError(403, "consent_required", "Allow Praman to read the repositories you select before connecting GitHub");
  const ref = parseRepoRef(repoFullName);
  if (!ref) throw new AppError(400, "bad_repo_url", `"${repoFullName}" is not a GitHub repository (use owner/repo or a github.com link)`);
  const analysed = await validateAndAnalyse(makeOctokit(identity.token), identity.login, ref); // throws for forks and repos that are not theirs
  const rule = milestoneProofRule({ skill: m.skill }, { fork: false, ownerIsStudent: true, detectedSkills: analysed.detectedSkills });
  if (!rule.ok) throw new AppError(422, "proof_rejected", rule.reason);
  const now = new Date();
  m.set("proof", { kind: "github", repoFullName: analysed.fullName, at: now });
  m.done = true;
  m.doneAt = now;
  await r.save();
  const profile = await ensureProfile(req.user!.id);
  if (!profile.skills.some((s) => sameSkill(s.name, m.skill))) {
    profile.skills.push({ name: canonicalLabel(m.skill), category: categoryOf(m.skill) });
    await profile.save();
  }
  await append(req.user!.id, "roadmap.proof_added", { skill: m.skill, repo: analysed.fullName }, `skill:${normSkill(m.skill)}`);
  res.json({ roadmap: roadmapView(r, null) });
});

roadmapRouter.patch("/me/roadmap/milestones/:id/topics/:key", async (req, res) => {
  const { done } = z.object({ done: z.boolean() }).parse(req.body);
  const r = await Roadmap.findOne({ userId: new Types.ObjectId(req.user!.id) });
  const m = r?.milestones.id(req.params.id);
  const t = m?.topics.find((x) => x.key === req.params.key);
  if (!r || !m || !t) throw notFound("Topic");
  t.done = done;
  await r.save();
  res.json({ roadmap: roadmapView(r, null) });
});
