// Files the demo student's academic appeal on Acme Cloud (run AFTER the student scenes are recorded) and stores the drive id.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { paths } from "./schema";
const API = "http://localhost:4000/api";
const statePath = path.join(paths.cache, "demo-state.json");
const state = JSON.parse(readFileSync(statePath, "utf8"));
const cookie = JSON.parse(readFileSync(state.studentStorage, "utf8")).cookies.map((c: any) => `${c.name}=${c.value}`).join("; ");
const ocookie = JSON.parse(readFileSync(state.officerStorage, "utf8")).cookies.map((c: any) => `${c.name}=${c.value}`).join("; ");
const drives = ((await (await fetch(`${API}/drives`, { headers: { cookie: ocookie } })).json()) as any).drives as any[];
const acme = drives.find((d) => /acme/i.test(d.company));
const id = String(acme._id ?? acme.id);
const r = await fetch(`${API}/me/drives/${id}/appeals`, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ ruleId: "min_cgpa", reason: "My semester 7 result was published after the records were confirmed. The updated CGPA is 7.1. Please re-check my academic record." }) });
console.log("appeal", r.status, (await r.text()).slice(0, 120));
state.appealDriveId = id;
writeFileSync(statePath, JSON.stringify(state, null, 2));
