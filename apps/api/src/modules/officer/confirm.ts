import { Types } from "mongoose";
import { normSkill, sameSkill } from "@praman/shared";
import { Profile } from "../../db/models";
import { AppError } from "../../util/errors";
import { append } from "../audit/audit";

/**
 * Records an officer's confirmation of one skill (a route to Verified). Idempotent: confirming twice keeps one entry.
 * Returns false when the skill was already confirmed.
 */
export async function confirmSkill(studentId: Types.ObjectId | string, skill: string, officer: { id: string; name: string }, note?: string): Promise<boolean> {
  const profile = await Profile.findOne({ userId: studentId });
  if (!profile || !profile.skills.some((s) => sameSkill(s.name, skill))) throw new AppError(404, "not_found", "The student does not list that skill");
  if (profile.confirmations.some((c) => sameSkill(c.skill ?? "", skill))) return false;
  profile.confirmations.push({ skill, by: new Types.ObjectId(officer.id), byName: officer.name, note, at: new Date() });
  await profile.save();
  await append(officer.id, "skill.confirmed", { studentId: String(studentId), skill }, `skill:${normSkill(skill)}`);
  return true;
}
