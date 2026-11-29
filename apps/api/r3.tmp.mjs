import fs from "node:fs";
import { call } from "./st.tmp.mjs";
const id = fs.readFileSync("D:/claude-tmp/sid.txt", "utf8").trim();
const s = (await call("GET", `/aimock/sessions/${id}`)).body.session;
console.log(s?.state, s?.error);
const r = await call("GET", `/aimock/sessions/${id}/report`);
console.log(r.status, JSON.stringify(r.body).slice(0, 300));
