import fs from "node:fs";
import { call } from "./st.tmp.mjs";
const id = fs.readFileSync("D:/claude-tmp/sid.txt", "utf8");
const ch = (await call("GET", `/aimock/sessions/${id}/coding`)).body.challenges[0];
console.log(ch.statement); console.log(JSON.stringify(ch.samples, null, 1)); console.log(ch.publicTests.length, "public tests");
