/**
 * Runs the whole API against a throw-away in-memory MongoDB, seeded with the demo colleges. Nothing touches Atlas.
 *   npm run dev:local -w @praman/api       (reads NVIDIA_API_KEY etc. from the repo-root .env)
 * Add PISTON_URL=http://localhost:2000 to enable Round 2. Sign in with a seeded student (see the printed credentials).
 */
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MongoMemoryServer } from "mongodb-memory-server";

const here = path.dirname(fileURLToPath(import.meta.url));
const cache = path.resolve(here, "../../../../.cache");
process.env.MONGOMS_DOWNLOAD_DIR ??= path.join(cache, "mongodb-binaries");
process.env.MONGOMS_MD5_CHECK ??= "false";
process.env.PISTON_URL ??= "http://localhost:2000"; // the local Piston container, if running

// Keep the throw-away database next to the repo instead of the system temp folder, which can be a nearly full system drive.
const dbPath = path.join(cache, "mongo-dev-data");
rmSync(dbPath, { recursive: true, force: true });
mkdirSync(dbPath, { recursive: true });
const mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 120_000, dbPath } });
process.env.MONGODB_URI = mongod.getUri();

const { connectDb } = await import("../db/connect");
const { createApp } = await import("../app");
const { config } = await import("../config");
const { seedDatabase } = await import("../seed/seed");
const { attachInterviewSocket } = await import("../modules/aimock/ws");
const { startSweeper } = await import("../modules/aimock/lifecycle");

await connectDb();
const { credentials: creds } = await seedDatabase({ reset: true });
const server = createApp().listen(config.port, () => console.log(`Praman API (local, in-memory DB) on :${config.port}`));
attachInterviewSocket(server);
startSweeper();
console.log("Demo sign-ins:", JSON.stringify(creds, null, 1).slice(0, 1200));

// A ready-to-use student with a realistic fictional profile, so the mock interview has real context to work from.
const { Tenant, User } = await import("../db/models");
const { runWithTenant } = await import("../db/context");
const tenant = await Tenant.findOne({ name: "Demo College A" });
const base = `http://localhost:${config.port}/api`;
const post = (url: string, body: unknown, cookie = "", method = "POST") => fetch(`${base}${url}`, { method, headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body) });
const reg = await post("/auth/register", { name: "Aarav Demo", email: "aarav.demo@demo.test", password: "demo1234", tenantId: String(tenant!._id) });
const cookie = (reg.headers.get("set-cookie") ?? "").split(";")[0];
await post("/me/profile/basics", { name: "Aarav Demo", collegeEmail: "aarav@college.edu", branch: "Information Technology", gradYear: 2026, targetRole: "Full-Stack Developer" }, cookie, "PUT");
await post("/me/profile/skills", { skills: ["React", "Node.js", "PostgreSQL", "TypeScript", "Python", "Git"].map((name) => ({ name })) }, cookie, "PUT");
await post("/me/profile/projects", { projects: [{ title: "Collaborative workspace", description: "A real-time document editor where several people edit the same page. WebSockets keep every browser in sync and PostgreSQL stores documents and revisions.", contribution: "I built the WebSocket sync layer, the revision history and the Postgres schema.", skills: ["React", "Node.js", "PostgreSQL"], link: "" }, { title: "Campus events app", description: "A small events board for my college with sign-ups and reminders.", contribution: "Solo project: REST API and the React front end.", skills: ["React", "Node.js"], link: "" }] }, cookie, "PUT");
await runWithTenant(String(tenant!._id), async () => { await User.updateOne({ email: "aarav.demo@demo.test" }, { $set: { onboardingDone: true } }); });
console.log("Demo student ready: aarav.demo@demo.test / demo1234 (Demo College A)");
process.on("SIGINT", async () => {
  await mongod.stop();
  process.exit(0);
});
