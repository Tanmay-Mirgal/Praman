// Visits every route a scene uses once, so Next's dev compiler is warm and no clip captures a compile spinner.
import { readFileSync } from "node:fs";
import path from "node:path";
import { paths } from "./schema";
const st = JSON.parse(readFileSync(path.join(paths.cache, "demo-state.json"), "utf8"));
const ck = (f: string) => JSON.parse(readFileSync(f, "utf8")).cookies.map((c: any) => `${c.name}=${c.value}`).join("; ");
const S = ck(st.studentStorage), O = ck(st.officerStorage);
const sid = st.sessionId;
const stu = ["/dashboard", "/student/skills", "/student/roadmap", `/p/${st.proofToken}`, "/student/targets", "/student/drives", `/student/practice/${sid}/aptitude`, `/student/practice/${sid}/coding`, `/student/practice/${sid}/lobby`, `/student/practice/${sid}/room`, `/student/practice/${sid}/report`, "/student/practice/history", "/student/practice"];
const off = ["/officer", "/officer/drives/new", `/officer/drives/${st.driveId}`, "/officer/signoffs", "/officer/cohort", "/officer/analytics", "/officer/students", "/officer/reports"];
for (const [ck2, urls] of [[S, stu], [O, off]] as const) for (const u of urls) { const t = Date.now(); const r = await fetch("http://localhost:3000" + u, { headers: { cookie: ck2 } }).catch(() => null); console.log(r?.status, u.slice(0, 50), Date.now() - t, "ms"); }
await fetch("http://localhost:3000/").catch(() => {});
