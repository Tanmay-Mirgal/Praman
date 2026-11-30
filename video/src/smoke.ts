// Visits every storyboard URL as the right role, logs console errors and takes a 1080p screenshot to .cache/smoke/.
import { chromium } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { paths } from "./schema";

const st = JSON.parse(readFileSync(path.join(paths.cache, "demo-state.json"), "utf8"));
const out = path.join(paths.cache, "smoke");
mkdirSync(out, { recursive: true });
const WEB = "http://localhost:3000";
const pages: [string, string, string][] = [
  ["landing", "", "/"],
  ["dashboard", "student", "/dashboard"],
  ["skills", "student", "/student/skills"],
  ["roadmap", "student", "/student/roadmap"],
  ["proof", "", `/p/${st.proofToken}`],
  ["targets", "student", "/student/targets"],
  ["drives", "student", "/student/drives"],
  ["practice", "student", "/student/practice"],
  ["history", "student", "/student/practice/history"],
  ["off-overview", "officer", "/officer"],
  ["off-drives", "officer", "/officer/drives"],
  ["off-drive", "officer", `/officer/drives/${st.driveId}`],
  ["off-signoffs", "officer", "/officer/signoffs"],
  ["off-cohort", "officer", "/officer/cohort"],
];
const browser = await chromium.launch();
for (const [name, role, url] of pages) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, storageState: role ? st[role + "Storage"] : undefined });
  const page = await ctx.newPage();
  const errs: string[] = [];
  page.on("console", (m) => m.type() === "error" && errs.push(m.text().slice(0, 120)));
  const res = await page.goto(WEB + url, { waitUntil: "networkidle", timeout: 90_000 }).catch((e) => ({ status: () => `ERR ${e.message.slice(0, 60)}` }));
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(out, `${name}.png`) });
  console.log(name.padEnd(14), String(res?.status()), page.url().replace(WEB, ""), errs.length ? "ERRORS: " + errs.join(" | ") : "");
  await ctx.close();
}
await browser.close();
