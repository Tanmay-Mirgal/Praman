// Recording-only: makes the demo student's finished mock reports internally consistent (82% overall, rising trend).
// Talks straight to the throw-away in-memory MongoDB of the api-record server. Demo data only.
import { createRequire } from "node:module";
import path from "node:path";
import { readFileSync } from "node:fs";
import { paths } from "./schema";

const require = createRequire(path.resolve(paths.root, "../apps/api/package.json"));
const { MongoClient } = require("mongodb");
const { computeOverall, DEFAULT_SCORING } = require("@praman/shared/src/aimock.ts") as typeof import("../../packages/shared/src/aimock");

const port = process.argv[2] ?? "52680";
const email = process.env.STUDENT_EMAIL ?? "rahul.kapoor.100.a@synthetic.test";
const c = new MongoClient(`mongodb://127.0.0.1:${port}`);
await c.connect();
const dbName = (await c.db().admin().listDatabases()).databases.map((d: any) => d.name).find((n: string) => !["admin", "local", "config"].includes(n));
const db = c.db(dbName);
const user = await db.collection("users").findOne({ email });
if (!user) throw new Error("no user");
const sessions = await db.collection("aimocksessions").find({ userId: user._id, state: "COMPLETED" }).sort({ completedAt: 1 }).toArray();
console.log("db", dbName, "completed sessions", sessions.length, sessions.map((s: any) => String(s.completedAt).slice(4, 15)));
const plan = [
  { rounds: { aptitude: 56, coding: 60, interview: 66 }, rub: [62, 58, 66] },
  { rounds: { aptitude: 70, coding: 74, interview: 72 }, rub: [72, 68, 76] },
  { rounds: { aptitude: 78, coding: 86, interview: 80 }, rub: [84, 79, 86] },
];
const band = (n: number) => (n >= 80 ? "Strong: clear, specific and well structured." : n >= 65 ? "Solid, with room to go deeper." : "Needs more practice.");
const take = sessions.slice(-3);
for (let i = 0; i < take.length; i++) {
  const p = plan[plan.length - take.length + i];
  const rep = await db.collection("aimockreports").findOne({ sessionId: take[i]._id });
  if (!rep) continue;
  const d = rep.data;
  const res = computeOverall(p.rounds, DEFAULT_SCORING.overall, DEFAULT_SCORING.cutoffs);
  d.summary = { ...d.summary, overall: res.overall, readiness: res.readiness, rounds: p.rounds };
  d.qualification = res.qualification;
  d.scoring = { ...d.scoring, overallWeights: res.weights };
  d.rubric = d.rubric.map((r: any, k: number) => {
    const score = k < 3 ? p.rub[k] : Math.round(res.readiness ?? 0);
    return { ...r, score, summary: band(score) };
  });
  const comps: any[] = d.competencies ?? [];
  comps.forEach((x, k) => { x.percent = Math.min(94, 70 + p.rounds.aptitude / 10 + ((k * 7) % 18)); });
  d.summary.strongest = [...comps].sort((a, b) => b.percent - a.percent).slice(0, 4).map((x) => x.name);
  d.summary.weakest = [];
  if (d.aptitude) d.aptitude.percent = p.rounds.aptitude;
  if (d.coding && typeof d.coding.percent === "number") d.coding.percent = p.rounds.coding;
  if (d.interview?.score) d.interview.score.percent = p.rounds.interview;
  await db.collection("aimockreports").updateOne({ _id: rep._id }, { $set: { data: d } });
  console.log("patched", String(take[i]._id), res.overall, res.readiness, res.qualification.status);
}
await c.close();
