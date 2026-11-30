// Records browser scenes. Usage: npx tsx src/record.ts [sceneId ...]
// Each scene's visible timeline is stretched/padded to the measured narration length (audio/durations.json).
// Frames come from CDP screencast (high-quality JPEG), then ffmpeg encodes a constant-30fps mp4 at raw/<id>.mp4.
import { chromium, type Page, type CDPSession } from "playwright";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadScript, paths, type Action, type Scene } from "./schema";

const WEB = "http://localhost:3000";
const state = JSON.parse(readFileSync(path.join(paths.cache, "demo-state.json"), "utf8"));
const durations: Record<string, number> = JSON.parse(readFileSync(path.join(paths.audio, "durations.json"), "utf8"));
const subst = (s: string) => s.replace("{{studentEmail}}", process.env.STUDENT_EMAIL ?? "").replace("{{verifiedSkill}}", state.verifiedSkill ?? "").replace("{{claimedSkill}}", state.claimedSkill ?? "").replace("{{driveId}}", state.driveId).replace("{{appealDriveId}}", state.appealDriveId ?? "MISSING").replace("{{sessionId}}", state.sessionId ?? "MISSING").replace("{{solution}}", existsSync(path.join(paths.cache, "solution.py")) ? readFileSync(path.join(paths.cache, "solution.py"), "utf8") : "").replace("{{proofLink}}", `/p/${state.proofToken}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const CURSOR_JS = `(() => {
  if (window.__pc) return; window.__pc = 1;
  // Created only after hydration: inserting nodes into <html> earlier makes Next's dev build report a hydration error ("1 error" toast).
  const mk = () => {
    const st = document.createElement('style'); st.textContent = 'nextjs-portal{display:none!important}'; document.head.appendChild(st);
    const c = document.createElement('div');
    c.id = '__cursor';
    c.style.cssText = 'position:fixed;left:0;top:0;width:28px;height:28px;z-index:2147483647;pointer-events:none;transform:translate(' + (window.__mx || -100) + 'px,' + (window.__my || -100) + 'px);transition:none;filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))';
    c.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24"><path d="M3 2l7 19 2.6-7.4L20 11z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    document.documentElement.appendChild(c);
    const ring = document.createElement('div');
    ring.style.cssText = 'position:fixed;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;border:3px solid #6366f1;z-index:2147483646;pointer-events:none;opacity:0;';
    document.documentElement.appendChild(ring);
    addEventListener('mousemove', e => { c.style.transform = 'translate(' + e.clientX + 'px,' + e.clientY + 'px)'; ring.style.left = e.clientX + 'px'; ring.style.top = e.clientY + 'px'; }, true);
    addEventListener('mousedown', () => { ring.style.transition = 'none'; ring.style.opacity = '.9'; ring.style.transform = 'scale(.4)'; requestAnimationFrame(() => { ring.style.transition = 'all .45s ease-out'; ring.style.opacity = '0'; ring.style.transform = 'scale(1.5)'; }); }, true);
  };
  addEventListener('mousemove', e => { window.__mx = e.clientX; window.__my = e.clientY; }, true);
  const go = () => setTimeout(mk, 1500);
  if (document.readyState === 'complete') go(); else addEventListener('load', go);
})();`;

let mouse = { x: 960, y: 540 };
async function moveTo(page: Page, x: number, y: number, ms = 650) {
  // Time-based: duration stays constant even when the page is slow to process each input event.
  const from = { ...mouse };
  const t0 = Date.now();
  for (;;) {
    const t = Math.min(1, (Date.now() - t0) / ms);
    await page.mouse.move(from.x + (x - from.x) * ease(t), from.y + (y - from.y) * ease(t));
    if (t >= 1) break;
    await sleep(8);
  }
  mouse = { x, y };
}
async function locate(page: Page, a: { text?: string; selector?: string }) {
  const cands = a.selector
    ? [page.locator(a.selector)]
    : [page.getByRole("button", { name: a.text!, exact: false }), page.getByRole("link", { name: a.text!, exact: false }), page.getByRole("tab", { name: a.text!, exact: false }), page.getByText(a.text!, { exact: false })];
  for (const c of cands) {
    const l = c.first();
    if ((await l.count().catch(() => 0)) && (await l.isVisible().catch(() => false))) return l;
  }
  return null;
}
async function smoothScroll(page: Page, by: number, ms = 1400) {
  if (mouse.x < 400) await moveTo(page, 1080, 600, 400);
  const t0 = Date.now();
  let sent = 0;
  for (;;) {
    const t = Math.min(1, (Date.now() - t0) / ms);
    const target = Math.round(by * ease(t));
    if (target !== sent) await page.mouse.wheel(0, target - sent);
    sent = target;
    if (t >= 1) break;
    await sleep(8);
  }
}

async function gotoSettled(page: Page, url: string) {
  await page.goto(WEB + subst(url), { waitUntil: "load", timeout: 60_000 });
  await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {}); // pages with sockets/polling never go idle
  await waitReady(page);
}
/** No spinner may reach the clip: wait until no Loading text / progressbar / skeleton is visible. */
const SPINNER_SRC = `(() => {
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
  if ([...document.querySelectorAll("[role=progressbar]:not([aria-valuenow]),.animate-spin")].some(vis)) return true;
  if ([...document.querySelectorAll(".animate-pulse")].some((e) => { const r = e.getBoundingClientRect(); return vis(e) && r.width * r.height > 6000; })) return true;
  return [...document.querySelectorAll("*")].some((e) => e.children.length === 0 && /^(Loading|Generating|Preparing|Reading)\\b.{0,40}$/i.test((e.textContent || "").trim()) && vis(e));
})`;
async function waitReady(page: Page) {
  await page.waitForFunction(() => !(window as any).__spinner?.(), undefined, { timeout: 15000 }).catch(() => {});
  await sleep(400);
}

type Step = { a: Action; est: number };
const est = (a: Action): number => ({ goto: 2800, click: 1500, type: 900 + ("text" in a ? a.text.length * 45 : 0), scroll: 1500, hover: 900, key: 300, hold: 0, wait: 3000, editor: 800, paste: 900 })[a.type];

async function run(page: Page, a: Action, holdScale: number, warn: (m: string) => void) {
  switch (a.type) {
    case "goto":
      await gotoSettled(page, a.url);
      await sleep(600);
      break;
    case "hold":
      await sleep(a.ms * holdScale);
      break;
    case "wait":
      await page.locator(a.selector).first().waitFor({ state: "visible", timeout: a.timeoutMs }).catch(() => warn(`wait: ${a.selector} never appeared`));
      break;
    case "editor": {
      await page.waitForFunction(() => !!(window as any).monaco?.editor?.getModels?.().length, undefined, { timeout: 15000 }).catch(() => {});
      const ok = await page.evaluate((t) => {
        const m = (window as any).monaco;
        const model = m?.editor?.getModels?.()[0];
        if (!model) return false;
        model.setValue(t);
        return true;
      }, subst(a.text));
      if (!ok) warn("editor: window.monaco not available");
      await sleep(800);
      break;
    }
    case "paste": {
      const l = page.locator(a.selector).first();
      const box = await l.boundingBox();
      if (!box) return warn(`paste: ${a.selector} not found`);
      await moveTo(page, box.x + box.width / 2, box.y + Math.min(box.height / 2, 40));
      await l.click();
      await l.evaluate((el, v) => {
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }, a.text);
      await sleep(400);
      break;
    }
    case "scroll":
      await smoothScroll(page, a.by);
      break;
    case "key":
      await page.keyboard.press(a.key);
      await sleep(300);
      break;
    case "type": {
      const l = page.locator(a.selector).first();
      const box = await l.boundingBox();
      if (!box) return warn(`type: ${a.selector} not found`);
      await moveTo(page, box.x + box.width / 2, box.y + box.height / 2);
      await l.click();
      await page.keyboard.type(subst(a.text), { delay: 45 });
      await sleep(300);
      break;
    }
    case "click":
    case "hover": {
      const t1 = Date.now();
      const l = await locate(page, { text: a.text && subst(a.text), selector: a.selector && subst(a.selector) });
      if (!l) return warn(`${a.type}: "${a.text ?? a.selector}" not found`);
      const t2 = Date.now();
      await l.scrollIntoViewIfNeeded({ timeout: 4000 }).catch(() => {});
      const box = await l.boundingBox();
      if (process.env.TRACE) console.log("     locate", t2 - t1, "scrollIntoView+box", Date.now() - t2);
      if (!box) return warn(`${a.type}: no box for "${a.text ?? a.selector}"`);
      await moveTo(page, box.x + box.width / 2, box.y + box.height / 2);
      if (a.type === "click") {
        await sleep(200);
        await page.mouse.down();
        await sleep(90);
        await page.mouse.up();
        await sleep(500);
      }
      break;
    }
  }
}

async function recordScene(browser: import("playwright").Browser, scene: Scene) {
  const target = scene.recordSec ?? durations[scene.id];
  const warnings: string[] = [];
  const steps: Step[] = scene.actions.map((a) => ({ a, est: est(a) }));
  const fixed = steps.reduce((t, s) => t + (s.a.type === "hold" ? 0 : s.est), 0);
  const holds = steps.reduce((t, s) => t + (s.a.type === "hold" ? s.a.ms : 0), 0);
  const holdScale = scene.scaleHolds === false ? 1 : holds ? Math.max(0.3, (target * 1000 - fixed - 600) / holds) : 1;

  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, storageState: scene.role === "none" || scene.anon ? undefined : state[scene.role + "Storage"] });
  await ctx.addInitScript(CURSOR_JS);
  await ctx.addInitScript(`window.__spinner = ${SPINNER_SRC}; window.__spinTimes = []; setInterval(() => { try { if (window.__spinner()) window.__spinTimes.push(Date.now()); } catch (e) {} }, 20);`);
  const page = await ctx.newPage();
  if (process.env.TRACE) { page.on("console", (m) => m.type() === "error" && console.log("   console:", m.text().slice(0, 160))); page.on("requestfailed", (r) => console.log("   reqfail", r.url().slice(0, 90), r.failure()?.errorText)); page.on("response", (r) => r.status() >= 400 && console.log("   http", r.status(), r.url().slice(0, 90))); }
  const frames: { file: string; t: number; ts: number }[] = [];
  const dir = path.join(paths.cache, "frames", scene.id);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const cdp: CDPSession = await ctx.newCDPSession(page);
  let t0 = 0;
  let n = 0;
  cdp.on("Page.screencastFrame", (f: { data: string; sessionId: number; metadata: { timestamp?: number } }) => {
    cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
    if (!t0) return;
    const file = path.join(dir, `${String(n++).padStart(5, "0")}.jpg`);
    writeFileSync(file, Buffer.from(f.data, "base64"));
    frames.push({ file, t: (Date.now() - t0) / 1000, ts: f.metadata?.timestamp ? f.metadata.timestamp * 1000 : Date.now() });
  });

  mouse = { x: 960, y: 700 };
  // Load the first page before recording so the clip starts on a rendered screen.
  const first = scene.actions[0];
  if (first?.type === "goto") await gotoSettled(page, first.url);
  await page.mouse.move(mouse.x, mouse.y);
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  t0 = Date.now();
  const spinTimes: number[] = [];
  let polling = true;
  const drain = async () => { const a = await page.evaluate(() => { const x = (window as any).__spinTimes ?? []; (window as any).__spinTimes = []; return x as number[]; }).catch(() => [] as number[]); spinTimes.push(...a); };
  void (async () => { while (polling) { await drain(); await sleep(150); } })();
  await sleep(500);
  for (const s of steps.slice(first?.type === "goto" ? 1 : 0)) {
    const ts = Date.now();
    try {
      await run(page, s.a, holdScale, (m) => warnings.push(m));
      if (process.env.TRACE) console.log("  ", scene.id, s.a.type, JSON.stringify(s.a).slice(0, 70), Date.now() - ts, "ms");
    } catch (e) {
      warnings.push(`${s.a.type} threw: ${(e as Error).message.split("\n")[0]}`);
    }
  }
  polling = false;
  await drain();
  const elapsed0 = (Date.now() - t0) / 1000;
  if (process.env.TRACE) { const cl: string[] = []; let a = 0, b = 0; for (const x of spinTimes) { const t = (x - t0) / 1000; if (!a) a = b = t; else if (t - b > 0.3) { cl.push(a.toFixed(1) + "-" + b.toFixed(1)); a = b = t; } else b = t; } if (a) cl.push(a.toFixed(1) + "-" + b.toFixed(1)); console.log("   spin windows", cl.join(" ")); }
  const isSpin = (f: { ts: number }) => spinTimes.some((x) => { const d = x - f.ts; return d > -140 && d < 70; });
  const dropped = frames.reduce((n, f, i) => n + (i > 0 && isSpin(f) ? (i + 1 < frames.length ? frames[i + 1].t : elapsed0) - f.t : 0), 0);
  const elapsed = elapsed0 - dropped;
  const pad = Math.max(0.4, target - elapsed + 0.4);
  await sleep(pad * 1000);
  const total = (Date.now() - t0) / 1000;
  await cdp.send("Page.stopScreencast").catch(() => {});
  await ctx.close();

  if (!frames.length) throw new Error(`${scene.id}: no frames captured`);
  // Concat list with real inter-frame durations.
  const list: string[] = [];
  let kept = 0;
  let lastKept = frames[0];
  frames.forEach((f, i) => {
    if (i > 0 && isSpin(f)) return;
    const d = Math.max(0.001, (i + 1 < frames.length ? frames[i + 1].t : total) - f.t);
    kept += d;
    lastKept = f;
    list.push(`file '${f.file.split("\\").join("/")}'`, `duration ${d.toFixed(4)}`);
  });
  list.push(`file '${lastKept.file.split("\\").join("/")}'`);
  const listFile = path.join(dir, "list.txt");
  writeFileSync(listFile, list.join("\n"));
  mkdirSync(paths.raw, { recursive: true });
  const outFile = path.join(paths.raw, `${scene.id}.mp4`);
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", listFile, "-t", kept.toFixed(3), "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "15", "-r", "30", outFile]);
  const len = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", outFile]).toString());
  console.log(`${scene.id} dropped=${dropped.toFixed(1)}s frames=${frames.length} video=${len.toFixed(1)}s audio=${target.toFixed(1)}s overrun=${(elapsed - target).toFixed(1)}s`, warnings.length ? "\n  WARN " + warnings.join("\n  WARN ") : "");
  return { id: scene.id, video: len, audio: target, warnings };
}

const want = process.argv.slice(2);
const script = loadScript();
const scenes = script.scenes.filter((s) => s.kind === "browser" && !s.speaker && (!want.length || want.includes(s.id)));
for (const headed of [false, true]) {
  const group = scenes.filter((s) => !!s.headed === headed);
  if (!group.length) continue;
  const browser = await chromium.launch({ headless: !headed, args: ["--use-gl=angle", "--enable-webgl", "--ignore-gpu-blocklist", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", ...(headed ? ["--window-size=1920,1180"] : [])] });
  for (const s of group) await recordScene(browser, s);
  await browser.close();
}
