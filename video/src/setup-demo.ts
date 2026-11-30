// Logs in the demo users over the API, stores Playwright storageState files, and picks the ids the script placeholders need.
// Writes .cache/demo-state.json. Uses only existing public API endpoints.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { paths } from "./schema";

const API = "http://localhost:4000/api";
const dir = paths.cache;
mkdirSync(dir, { recursive: true });

async function login(email: string, file: string) {
  const r = await fetch(`${API}/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: "demo1234" }) });
  if (!r.ok) throw new Error(`login ${email}: ${r.status} ${await r.text()}`);
  const userId = ((await r.json()) as any).user?.id as string;
  const cookies = r.headers.getSetCookie().map((c) => {
    const [kv, ...attrs] = c.split(";").map((x) => x.trim());
    const i = kv.indexOf("=");
    const a = Object.fromEntries(attrs.map((x) => x.split("=")).map(([k, v]) => [k.toLowerCase(), v ?? true]));
    return { name: kv.slice(0, i), value: kv.slice(i + 1), domain: "localhost", path: "/", expires: Date.now() / 1000 + 6 * 3600, httpOnly: !!a.httponly, secure: false, sameSite: "Lax" as const };
  });
  const storage = path.join(dir, file);
  writeFileSync(storage, JSON.stringify({ cookies, origins: [] }));
  return { userId, storage, cookie: cookies.map((c) => `${c.name}=${c.value}`).join("; ") };
}
const get = async (cookie: string, url: string) => (await fetch(`${API}${url}`, { headers: { cookie } })).json() as Promise<any>;
const post = async (cookie: string, url: string, body: unknown = {}) => {
  const r = await fetch(`${API}${url}`, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json().catch(() => ({}))) as any };
};

const student = await login(process.env.STUDENT_EMAIL ?? "pratik.singh.96.a@synthetic.test", "student.json");
const officer = await login("officer.a@demo.test", "officer.json");
const officerB = await login("officer.b@demo.test", "officerB.json");

// The officer drive with the most applicants.
const { drives } = await get(officer.cookie, "/drives");
let best: { id: string; n: number } | undefined;
for (const d of drives ?? []) {
  const a = await get(officer.cookie, `/drives/${d._id ?? d.id}/applications`);
  const n = (a.applications ?? a.items ?? []).length;
  if (!best || n > best.n) best = { id: String(d._id ?? d.id), n };
}
// A failing academic rule on one drive (Acme Cloud needs CGPA 7.0), confirmed by the officer, so the Appeal flow is real.
const acad = await fetch(`${API}/officer/students/${student.userId}/academics`, { method: "PATCH", headers: { "content-type": "application/json", cookie: officer.cookie }, body: JSON.stringify({ cgpa: 6.8, backlogs: 0 }) });
console.log("academics", acad.status);
// Two self-declared skills so the Claimed tier and the Request sign-off flow are visible (idempotent: existing names are kept).
const prof = await get(student.cookie, "/me/profile");
const have: string[] = (prof.skills ?? []).map((x: any) => x.name);
const add = ["Docker", "GraphQL"].filter((n) => !have.some((h) => h.toLowerCase() === n.toLowerCase()));
if (add.length) {
  const r = await fetch(`${API}/me/profile/skills`, { method: "PUT", headers: { "content-type": "application/json", cookie: student.cookie }, body: JSON.stringify({ skills: [...have, ...add].map((name) => ({ name })) }) });
  console.log("skills", r.status, add.join(","));
}
const prof2 = await get(student.cookie, "/me/profile");
const verifiedSkill = (prof2.skills ?? []).find((x: any) => x.tier === "verified" || x.status === "verified")?.name;
const claimedSkill = (prof2.skills ?? []).find((x: any) => x.status === "self_declared")?.name;
console.log("skills picked", verifiedSkill, claimedSkill);
const myAppeals = await get(student.cookie, "/me/appeals");
for (const ap of (myAppeals.appeals ?? []).filter((x: any) => x.status === "pending")) await fetch(`${API}/me/appeals/${ap.id}`, { method: "DELETE", headers: { cookie: student.cookie } });
// Recordings must be repeatable: clear any pending sign-off requests left by an earlier take.
const mine = await get(student.cookie, "/me/signoffs");
for (const so of (mine.signoffs ?? []).filter((x: any) => x.status === "pending")) await fetch(`${API}/me/signoffs/${so.id}`, { method: "DELETE", headers: { cookie: student.cookie } });
const share = await post(student.cookie, "/me/share");
const prev = existsSync(path.join(dir, "demo-state.json")) ? JSON.parse(readFileSync(path.join(dir, "demo-state.json"), "utf8")) : {};
const state = { verifiedSkill, claimedSkill, sessionId: prev.sessionId, studentStorage: student.storage, officerStorage: officer.storage, officerBStorage: officerB.storage, driveId: best?.id, driveApplicants: best?.n, proofToken: share.body.token };
writeFileSync(path.join(dir, "demo-state.json"), JSON.stringify(state, null, 2));
console.log({ ...state, proofToken: state.proofToken ? "set" : "MISSING" }, "drives:", drives?.length);
