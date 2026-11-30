import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const st = JSON.parse(readFileSync("D:/praman/video/.cache/demo-state.json", "utf8"));
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 }, storageState: st.officerStorage });
const p = await ctx.newPage();
const chk = `(() => { const vis=(e)=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(e).visibility!=="hidden"}; return {sp:[...document.querySelectorAll("[role=progressbar]:not([aria-valuenow]),.animate-spin")].filter(vis).map(e=>"SP "+e.tagName+e.className.toString().slice(0,40)), pulse:[...document.querySelectorAll(".animate-pulse")].filter(e=>{const r=e.getBoundingClientRect();return vis(e)&&r.width*r.height>6000}).map(e=>"PU "+e.className.toString().slice(0,60)), txt:[...document.querySelectorAll("*")].filter(e=>e.children.length===0&&/^(Loading|Generating|Preparing)\b.{0,40}$/i.test((e.textContent||"").trim())&&vis(e)).map(e=>"TX "+e.textContent)} })()`;
await p.goto(`http://localhost:3000/officer/drives/${st.driveId}`); await p.waitForTimeout(3000);
console.log("page", JSON.stringify(await p.evaluate(chk)));
await p.locator("li button.text-left").first().click();
for (let i = 0; i < 6; i++) { console.log("drawer", i, JSON.stringify(await p.evaluate(chk))); await p.waitForTimeout(500); }
await p.keyboard.press("Escape"); await p.waitForTimeout(500);
await p.getByRole("button", { name: "Approve top 5" }).first().click();
for (let i = 0; i < 8; i++) { console.log("modal", i, JSON.stringify(await p.evaluate(chk))); await p.waitForTimeout(400); }
await b.close();
