import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const st = JSON.parse(readFileSync(".cache/demo-state.json", "utf8"));
const mode = process.argv[2];
const b = await chromium.launch({ headless: mode === "headless", args: ["--use-gl=angle", "--enable-webgl", "--ignore-gpu-blocklist"] });
const c = await b.newContext({ viewport: { width: 1920, height: 1080 }, storageState: st.studentStorage });
const p = await c.newPage();
await p.goto(`http://localhost:3000/student/practice/${st.sessionId}/lobby`, { waitUntil: "load" });
await p.waitForTimeout(3000);
const cdp = await c.newCDPSession(p);
if (mode === "screencast") { cdp.on("Page.screencastFrame", (f: any) => cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {})); await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: 1920, maxHeight: 1080 }); }
const t = Date.now();
for (let i = 0; i < 30; i++) await p.mouse.move(500 + i * 10, 500 + i * 5);
console.log(mode, "30 moves", Date.now() - t, "ms");
await b.close();
