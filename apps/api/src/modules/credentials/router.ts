import { Router } from "express";
import { z } from "zod";
import { randomBytes } from "node:crypto";
import { Types } from "mongoose";
import { Evidence, Skill, StudentSkill, Tenant, User, VerifiableCredential } from "../../db/models";
import { unscoped } from "../../db/tenantPlugin";
import { requireAuth } from "../../middleware/auth";
import { requireRole } from "../../middleware/rbac";
import { AppError, notFound, parseObjectId } from "../../util/errors";
import { append } from "../audit/audit";
import { publicKeyPem, signPayload, verifyPayload } from "../../util/sign";

/** Student side: opt in, per skill, to a public signed proof. Only VERIFIED skills qualify. */
export const credentialsRouter = Router();
credentialsRouter.use(requireAuth);

credentialsRouter.get("/me/credentials", requireRole("student"), async (req, res) => {
  const items = await VerifiableCredential.find({ userId: new Types.ObjectId(req.user!.id), revokedAt: { $exists: false } }).lean();
  res.json({
    credentials: items.map((c) => ({
      id: c._id,
      publicId: c.publicId,
      studentSkillId: c.studentSkillId,
      skill: (c.payload as { skill: string }).skill,
      issuedAt: c.createdAt,
    })),
  });
});

credentialsRouter.post("/me/credentials", requireRole("student"), async (req, res) => {
  const { studentSkillId } = z.object({ studentSkillId: z.string() }).parse(req.body);
  const ss = await StudentSkill.findOne({ _id: parseObjectId(studentSkillId, "Skill"), userId: new Types.ObjectId(req.user!.id) });
  if (!ss) throw notFound("Skill");
  if (ss.state !== "verified") throw new AppError(409, "not_verified", "Only verified skills can have a public proof");
  const existing = await VerifiableCredential.findOne({ studentSkillId: ss._id, revokedAt: { $exists: false } });
  if (existing) return void res.json({ publicId: existing.publicId, existing: true });

  const [user, skill, tenant, evidenceCount] = await Promise.all([
    User.findById(req.user!.id).lean(),
    Skill.findById(ss.skillId).lean(),
    Tenant.findById(req.user!.tenantId).lean(),
    Evidence.countDocuments({ studentSkillId: ss._id }),
  ]);
  const [first, ...rest] = (user?.name ?? "Student").trim().split(/\s+/);
  const publicId = randomBytes(12).toString("hex");
  const payload = {
    v: 1,
    id: publicId,
    skill: skill?.label ?? "Skill",
    holder: rest.length ? `${first} ${rest[rest.length - 1][0]}.` : first, // minimal: first name + last initial
    institution: tenant?.name ?? "",
    verifiedAt: ss.verifiedAt?.toISOString() ?? null,
    expiresAt: ss.expiresAt?.toISOString() ?? null,
    method: ss.source === "attestation" ? "mentor attestation" : "viva",
    evidenceCount,
  };
  await VerifiableCredential.create({ publicId, studentSkillId: ss._id, userId: ss.userId, payload, signature: signPayload(payload) });
  await append(req.user!.id, "credential.issued", { publicId, studentSkillId: String(ss._id) });
  res.status(201).json({ publicId });
});

credentialsRouter.delete("/me/credentials/:publicId", requireRole("student"), async (req, res) => {
  const c = await VerifiableCredential.findOne({ publicId: req.params.publicId, userId: new Types.ObjectId(req.user!.id) });
  if (!c) throw notFound("Credential");
  c.revokedAt = new Date();
  await c.save();
  await append(req.user!.id, "credential.revoked", { publicId: c.publicId });
  res.json({ revoked: true });
});

/** Public side: no login. Explicitly unscoped, returns only the minimal signed payload plus live status. */
export const publicRouter = Router();

publicRouter.get("/verify/:publicId", async (req, res) => {
  const id = z.string().regex(/^[0-9a-f]{24}$/).safeParse(req.params.publicId);
  if (!id.success) throw notFound("Proof");
  const c = await unscoped(VerifiableCredential.findOne({ publicId: id.data })).lean();
  if (!c) throw notFound("Proof");
  const signatureValid = verifyPayload(c.payload, c.signature);
  const ss = await unscoped(StudentSkill.findById(c.studentSkillId)).lean();
  let status: "valid" | "revoked" | "expired" | "no_longer_valid" = "valid";
  if (c.revokedAt) status = "revoked";
  else if (!ss) status = "no_longer_valid";
  else if (ss.state === "expired" || (ss.expiresAt && ss.expiresAt.getTime() < Date.now())) status = "expired";
  else if (ss.state !== "verified") status = "no_longer_valid";
  res.json({ valid: signatureValid && status === "valid", status, signatureValid, proof: c.payload, publicKey: publicKeyPem() });
});
