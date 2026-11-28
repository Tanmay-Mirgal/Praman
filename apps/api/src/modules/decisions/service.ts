import { Types } from "mongoose";
import {
  buildSnapshot,
  evaluate,
  hashSnapshot,
  ruleSetDefinitionSchema,
  type CohortStudent,
  type RuleSetDefinition,
} from "@praman/shared";
import { Decision, Drive, RuleSet, StudentSkill, User } from "../../db/models";
import { append } from "../audit/audit";
import { notFound } from "../../util/errors";

/** Current-batch students only (past-batch synthetic alumni are used for outcomes/forecasting). */
export const CURRENT_STUDENTS = { role: "student", isPreviousBatch: { $ne: true } } as const;

export function parseDefinition(def: unknown): RuleSetDefinition {
  return ruleSetDefinitionSchema.parse(def);
}

export async function verifiedSkillIdsByUser(userIds?: Types.ObjectId[]): Promise<Map<string, string[]>> {
  const filter: Record<string, unknown> = { state: "verified" };
  if (userIds) filter.userId = { $in: userIds };
  const rows = await StudentSkill.find(filter).select("userId skillId").lean();
  const map = new Map<string, string[]>();
  for (const r of rows) {
    const k = String(r.userId);
    map.set(k, [...(map.get(k) ?? []), String(r.skillId)]);
  }
  return map;
}

export async function loadCohort(): Promise<CohortStudent[]> {
  const students = await User.find(CURRENT_STUDENTS).lean();
  const verified = await verifiedSkillIdsByUser();
  return students.map((s) => ({
    id: String(s._id),
    name: s.name,
    cgpa: s.cgpa,
    backlogs: s.backlogs,
    branch: s.branch,
    gender: s.gender,
    category: s.category,
    verifiedSkillIds: verified.get(String(s._id)) ?? [],
  }));
}

export async function activeRuleSet() {
  const rs = await RuleSet.findOne({ isActive: true }).sort({ version: -1 });
  if (!rs) throw notFound("Active rule set");
  return rs;
}

/** Evaluate one student for one rule set and build the Decision fields (no write). */
export function computeDecision(
  student: { cgpa?: number | null; backlogs?: number | null },
  verifiedSkillIds: string[],
  ruleSet: { _id: Types.ObjectId; version: number; definition: unknown },
) {
  const snapshot = buildSnapshot(student, verifiedSkillIds);
  const result = evaluate(snapshot, snapshot.verifiedSkillIds, parseDefinition(ruleSet.definition));
  return {
    ruleSetId: ruleSet._id,
    ruleVersion: ruleSet.version,
    inputSnapshot: snapshot,
    inputHash: hashSnapshot(snapshot),
    eligible: result.eligible,
    reasons: result.reasons,
  };
}

/**
 * Latest decision for (user, drive). Reuses it when inputs and rule version are unchanged
 * (or when an appeal override applies to the current version); otherwise writes a new one.
 */
export async function getOrCreateDecision(
  student: { _id: Types.ObjectId; cgpa?: number | null; backlogs?: number | null },
  verifiedSkillIds: string[],
  drive: { _id: Types.ObjectId; ruleSetId: Types.ObjectId },
  actor: string,
) {
  const ruleSet = await RuleSet.findById(drive.ruleSetId);
  if (!ruleSet) throw notFound("Rule set");
  const latest = await Decision.findOne({ userId: student._id, driveId: drive._id }).sort({ createdAt: -1, _id: -1 });
  const fresh = computeDecision(student, verifiedSkillIds, ruleSet);
  if (latest && latest.ruleVersion === ruleSet.version) {
    if (latest.overrideReason) return latest;
    if (latest.inputHash === fresh.inputHash) return latest;
  }
  const created = await Decision.create({ userId: student._id, driveId: drive._id, ...fresh });
  await append(actor, "decision.created", {
    decisionId: String(created._id),
    driveId: String(drive._id),
    ruleVersion: fresh.ruleVersion,
    eligible: fresh.eligible,
  });
  return created;
}

/** Re-evaluate every drive for the whole cohort against its current rule set (used on publish). */
export async function reevaluateAllDrives(actor: string): Promise<number> {
  const drives = await Drive.find();
  const students = await User.find(CURRENT_STUDENTS).lean();
  const verified = await verifiedSkillIdsByUser();
  let written = 0;
  for (const drive of drives) {
    const ruleSet = await RuleSet.findById(drive.ruleSetId);
    if (!ruleSet) continue;
    const docs = students.map((s) => ({
      userId: s._id,
      driveId: drive._id,
      ...computeDecision(s, verified.get(String(s._id)) ?? [], ruleSet),
    }));
    if (docs.length) {
      await Decision.insertMany(docs);
      written += docs.length;
    }
  }
  await append(actor, "decisions.reevaluated", { decisions: written });
  return written;
}
