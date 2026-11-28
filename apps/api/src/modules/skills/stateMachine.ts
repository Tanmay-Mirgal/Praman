import type { Types } from "mongoose";
import type { SkillState } from "@praman/shared";
import { ApprovalItem, Attestation, Evidence, StudentSkill } from "../../db/models";
import { AppError } from "../../util/errors";
import { append } from "../audit/audit";

/**
 * The ONLY module that writes StudentSkill.state after creation.
 * No AI is involved in any transition.
 */

export const VERIFY_VALID_MONTHS = 12;

// Pure transition table. Notably there is no viva-failure edge: a failed viva never lowers state.
const ALLOWED: Record<SkillState, SkillState[]> = {
  claimed: ["observed", "evidence_linked"],
  observed: ["evidence_linked", "claimed" /* consent revoke only */],
  evidence_linked: ["verified", "claimed" /* consent revoke only */],
  verified: ["expired", "claimed" /* consent revoke only */],
  expired: ["evidence_linked", "claimed"],
};

/**
 * `attested` opens the non-repo route: a mentor attestation (still needing an approved check)
 * can verify a skill that has no repo evidence, from any non-verified state.
 */
export const canTransition = (from: SkillState, to: SkillState, opts: { attested?: boolean } = {}): boolean =>
  from === to ||
  ALLOWED[from].includes(to) ||
  (opts.attested === true && to === "verified" && from !== "verified");

/** Hard rule 1, pure: needs (>=1 evidence OR a mentor attestation) AND an approved check. */
export function canVerify(input: {
  evidenceCount: number;
  attestationCount: number;
  approvedCheck: boolean;
}): { ok: true } | { ok: false; reason: string } {
  if (!input.approvedCheck) return { ok: false, reason: "No approved check (viva/attestation review)" };
  if (input.evidenceCount < 1 && input.attestationCount < 1) {
    return { ok: false, reason: "No evidence and no mentor attestation" };
  }
  return { ok: true };
}

export function addMonths(date: Date, months: number): Date {
  const d = new Date(date);
  d.setMonth(d.getMonth() + months);
  return d;
}

/**
 * claimed (or new) -> observed: a repo-level signal exists (e.g. GitHub reports the language in a repo the
 * student authored in) but no authored file evidence for this skill yet. Never touches any higher state.
 */
export async function observeSkill(userId: Types.ObjectId, skillId: Types.ObjectId) {
  const ss = await StudentSkill.findOne({ userId, skillId });
  if (!ss) return StudentSkill.create({ userId, skillId, state: "observed", source: "github" });
  if (ss.state === "claimed") {
    ss.state = "observed";
    ss.source = "github";
    await ss.save();
  }
  return ss;
}

/** claimed/observed/expired -> evidence_linked. Never touches a verified skill. */
export async function linkEvidence(userId: Types.ObjectId, skillId: Types.ObjectId) {
  let ss = await StudentSkill.findOne({ userId, skillId });
  if (!ss) {
    ss = await StudentSkill.create({ userId, skillId, state: "evidence_linked", source: "github" });
    return ss;
  }
  if (ss.state === "claimed" || ss.state === "observed" || ss.state === "expired") {
    ss.state = "evidence_linked";
    ss.source = "github";
    await ss.save();
  }
  return ss;
}

/**
 * Verify a skill. Requires an APPROVED ApprovalItem referencing this skill plus
 * evidence or attestation. Throws otherwise (hard rule 1).
 */
export async function verifySkill(
  studentSkillId: Types.ObjectId,
  approvalItemId: Types.ObjectId,
  via: "viva" | "attestation",
  actorId: string,
) {
  const ss = await StudentSkill.findById(studentSkillId);
  if (!ss) throw new AppError(404, "not_found", "Skill not found");
  if (!canTransition(ss.state as SkillState, "verified", { attested: via === "attestation" })) {
    throw new AppError(409, "invalid_transition", `Cannot verify a skill that is ${ss.state}`);
  }
  const item = await ApprovalItem.findById(approvalItemId);
  const approved = Boolean(
    item &&
      item.status === "approved" &&
      String((item.payload as { studentSkillId?: string }).studentSkillId) === String(ss._id),
  );
  const [evidenceCount, attestationCount] = await Promise.all([
    Evidence.countDocuments({ studentSkillId: ss._id }),
    Attestation.countDocuments({ studentSkillId: ss._id }),
  ]);
  const check = canVerify({ evidenceCount, attestationCount, approvedCheck: approved });
  if (!check.ok) throw new AppError(409, "verification_refused", check.reason);

  const now = new Date();
  ss.state = "verified";
  ss.verifiedAt = now;
  ss.expiresAt = addMonths(now, VERIFY_VALID_MONTHS);
  ss.source = via === "attestation" ? "attestation" : "github";
  await ss.save();
  await append(actorId, "skill.verified", { studentSkillId: String(ss._id), via });
  return ss;
}

/** A failed or rejected viva changes nothing. Kept explicit so the rule is greppable and tested. */
export async function recordFailedViva(studentSkillId: Types.ObjectId) {
  return StudentSkill.findById(studentSkillId); // intentionally no write
}

/** Consent revoke: github-sourced skills fall back to claimed. */
export async function revertGithubSkills(userId: Types.ObjectId): Promise<number> {
  const res = await StudentSkill.updateMany(
    { userId, source: "github", state: { $in: ["observed", "evidence_linked", "verified", "expired"] } },
    { $set: { state: "claimed", source: "manual" }, $unset: { verifiedAt: 1, expiresAt: 1 } },
  );
  return res.modifiedCount;
}

/** verified -> expired when past expiresAt. Run per tenant context. */
export async function expireSkills(now = new Date()): Promise<number> {
  const due = await StudentSkill.find({ state: "verified", expiresAt: { $lt: now } });
  for (const ss of due) {
    ss.state = "expired";
    await ss.save();
    await append("system", "skill.expired", { studentSkillId: String(ss._id) });
  }
  return due.length;
}
