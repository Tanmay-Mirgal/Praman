import { Types } from "mongoose";
import { ApprovalItem, Evidence, User, VivaSession } from "../../db/models";
import { append } from "../audit/audit";
import { revertGithubSkills } from "../skills/stateMachine";
import { AppError } from "../../util/errors";

export async function grantConsent(userId: string) {
  const user = await User.findById(userId);
  if (!user) throw new AppError(404, "not_found", "User not found");
  user.consentAt = new Date();
  user.consentRevokedAt = undefined;
  await user.save();
  await append(userId, "consent.granted", {});
  return user;
}

/** Deletes evidence + viva sessions, reverts github-sourced skills to claimed. */
export async function revokeConsent(userId: string) {
  const uid = new Types.ObjectId(userId);
  const user = await User.findById(uid);
  if (!user) throw new AppError(404, "not_found", "User not found");

  const sessions = await VivaSession.find({ userId: uid }).select("_id").lean();
  const sessionIds = sessions.map((s) => s._id);
  const evidence = await Evidence.deleteMany({ userId: uid });
  await VivaSession.deleteMany({ userId: uid });
  // Pending reviews of deleted grades are moot.
  await ApprovalItem.updateMany(
    { refId: { $in: sessionIds }, status: "pending" },
    { $set: { status: "rejected", note: "Consent revoked" } },
  );
  const reverted = await revertGithubSkills(uid);

  user.consentAt = undefined;
  user.consentRevokedAt = new Date();
  user.githubTokenEnc = undefined;
  await user.save();

  await append(userId, "consent.revoked", {
    evidenceDeleted: evidence.deletedCount,
    vivaSessionsDeleted: sessionIds.length,
    skillsReverted: reverted,
  });
  return { evidenceDeleted: evidence.deletedCount, skillsReverted: reverted };
}
