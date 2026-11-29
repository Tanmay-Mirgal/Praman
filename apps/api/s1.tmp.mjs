import fs from "node:fs";
import { call, until } from "./st.tmp.mjs";
for (let i = 0; i < 30; i++) { try { await fetch("http://localhost:4000/api/health"); break; } catch { await new Promise((r) => setTimeout(r, 4000)); } }
console.log("login", (await call("POST", "/auth/login", { email: "aarav.demo@demo.test", password: "demo1234" })).status);
const c = await call("POST", "/aimock/sessions", { config: { role: "Full-Stack Developer", difficulty: "intermediate", persona: "senior-swe", language: "python", length: "short" } });
const id = c.body.session.id; fs.writeFileSync("D:/claude-tmp/sid.txt", id); console.log("session", id);
await call("POST", `/aimock/sessions/${id}/aptitude/start`, {});
await until(async () => { const r = await call("GET", `/aimock/sessions/${id}`); const s = r.body.session; if (!s) return false; if (s.state === "FAILED") throw new Error(s.error); return s.state === "APTITUDE_IN_PROGRESS"; }, 300000);
const apt = (await call("GET", `/aimock/sessions/${id}/aptitude`)).body;
console.log(JSON.stringify(Object.keys(apt)), "durationSec" in apt ? apt.durationSec : "");
apt.questions.forEach((q, i) => console.log(`\n${i + 1}. [${q.qid}] ${q.statement}\n` + q.options.map((o, j) => `   ${j}) ${o}`).join("\n")));
