import { chromium } from "playwright";
import { readFileSync, mkdirSync } from "node:fs";
const st = JSON.parse(readFileSync(".cache/demo-state.json", "utf8"));
const b = await chromium.launch();
const c = await b.newContext({ viewport: { width: 1920, height: 1080 }, storageState: st.officerStorage });
const p = await c.newPage();
mkdirSync(".cache/off", { recursive: true });
for (const [n, u] of [["new", "/officer/drives/new"], ["students", "/officer/students"], ["analytics", "/officer/analytics"], ["reports", "/officer/reports"], ["overview", "/officer"]]) {
  await p.goto("http://localhost:3000" + u, { waitUntil: "load" });
  await p.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
  await p.waitForTimeout(800);
  await p.screenshot({ path: `.cache/off/${n}.png` });
  console.log(n, (await p.locator("main").innerText()).replace(/\n+/g, " | ").slice(0, 260));
}
await b.close();
