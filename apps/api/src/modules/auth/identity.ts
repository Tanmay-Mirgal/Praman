import { Types } from "mongoose";
import mongoose from "mongoose";

/**
 * Raw-collection helpers for the few things Better Auth has no public server API for. Better Auth's Mongo adapter stores every
 * reference to a user (`userId`) as an ObjectId, so the helpers query and write ObjectIds (pinned by tests/auth.test.ts).
 */
const accounts = () => mongoose.connection.collection("ba_account");
const sessions = () => mongoose.connection.collection("ba_session");
const oid = (id: string) => new Types.ObjectId(id);

/** Stores (or replaces) the single email+password credential of a user. `passwordHash` must be a bcrypt hash. */
export async function setCredential(userId: string, passwordHash: string): Promise<void> {
  const now = new Date();
  await accounts().updateOne(
    { userId: oid(userId), providerId: "credential" },
    { $set: { password: passwordHash, accountId: userId, updatedAt: now }, $setOnInsert: { createdAt: now } },
    { upsert: true },
  );
}

export async function hasCredential(userId: string): Promise<boolean> {
  return Boolean(await accounts().findOne({ userId: oid(userId), providerId: "credential" }, { projection: { _id: 1 } }));
}

const users = () => mongoose.connection.collection("users");

/** Removes the user's GitHub link (and with it the stored token) and the GitHub login/id kept on the user, so none can outlive the link. */
export async function dropGithubAccounts(userId: string): Promise<number> {
  const { deletedCount } = await accounts().deleteMany({ userId: oid(userId), providerId: "github" });
  await users().updateOne({ _id: oid(userId) }, { $unset: { githubLogin: "", githubId: "" } });
  return deletedCount;
}

/**
 * Deletes sessions and accounts whose user no longer exists. The earlier hand-written bridge could leave such rows (an abandoned
 * callback), and an orphaned GitHub row makes Better Auth refuse that GitHub account for everyone.
 */
export async function purgeOrphans(): Promise<number> {
  let removed = 0;
  for (const col of [accounts(), sessions()]) {
    const orphans = await col.aggregate([{ $lookup: { from: "users", localField: "userId", foreignField: "_id", as: "u" } }, { $match: { u: { $size: 0 } } }, { $project: { _id: 1 } }]).toArray();
    if (orphans.length) removed += (await col.deleteMany({ _id: { $in: orphans.map((o) => o._id) } })).deletedCount;
  }
  return removed;
}

/** Deletes every session and every linked account of a user (privacy erase). */
export async function revokeAllAuth(userId: string): Promise<{ sessions: number; accounts: number }> {
  const [s, a] = await Promise.all([sessions().deleteMany({ userId: oid(userId) }), accounts().deleteMany({ userId: oid(userId) })]);
  return { sessions: s.deletedCount, accounts: a.deletedCount };
}

/** Creates a token-less GitHub link for a user who linked GitHub before Better Auth; returns false if one already exists. */
export async function ensureGithubStub(userId: string, githubId: number): Promise<boolean> {
  if (await accounts().findOne({ userId: oid(userId), providerId: "github" }, { projection: { _id: 1 } })) return false;
  const now = new Date();
  await accounts().insertOne({ userId: oid(userId), providerId: "github", accountId: String(githubId), createdAt: now, updatedAt: now });
  return true;
}

/** Removes every sign-in row (credential, GitHub) of the given users. Used when demo seed data is replaced. */
export async function removeAccounts(userIds: string[]): Promise<void> {
  if (userIds.length) await accounts().deleteMany({ userId: { $in: userIds.map(oid) } });
}
