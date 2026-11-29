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

/** Removes the user's GitHub link (and with it the stored token). */
export async function dropGithubAccounts(userId: string): Promise<number> {
  return (await accounts().deleteMany({ userId: oid(userId), providerId: "github" })).deletedCount;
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
