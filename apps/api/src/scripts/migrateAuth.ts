import mongoose from "mongoose";
import { pathToFileURL } from "node:url";
import { connectDb } from "../db/connect";
import { ensureGithubStub, hasCredential, purgeOrphans, setCredential } from "../modules/auth/identity";

/**
 * One-off, idempotent: moves identity that older versions kept on the user document into Better Auth's account rows.
 *  - a bcrypt `passwordHash` becomes the user's credential row (the hash is reused, nobody resets a password);
 *  - a legacy `githubId` becomes a token-less GitHub link, so GitHub sign-in keeps working (repositories need Connect GitHub again);
 *  - sessions/accounts whose user no longer exists (left by the old bridge) are deleted.
 * Otherwise it only adds rows. `passwordHash` stays on the document so rolling back to the previous release keeps password login working.
 */
export async function migrateAuth(): Promise<{ credentials: number; githubStubs: number; orphans: number }> {
  const orphans = await purgeOrphans(); // first: a leftover row for the same GitHub id would otherwise collide with the stub below
  const users = mongoose.connection.collection("users");
  let credentials = 0;
  let githubStubs = 0;
  for await (const u of users.find({ passwordHash: { $type: "string" } }, { projection: { passwordHash: 1 } })) {
    if (await hasCredential(String(u._id))) continue;
    await setCredential(String(u._id), u.passwordHash as string);
    credentials++;
  }
  for await (const u of users.find({ githubId: { $type: "number" } }, { projection: { githubId: 1 } })) {
    if (await ensureGithubStub(String(u._id), u.githubId as number)) githubStubs++;
  }
  return { credentials, githubStubs, orphans };
}

async function main() {
  await connectDb();
  const result = await migrateAuth();
  console.log("migrateAuth:", result);
  await mongoose.disconnect();
}

// Run only when executed directly (not when imported by tests).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
