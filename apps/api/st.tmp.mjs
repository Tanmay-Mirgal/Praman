import fs from "node:fs";
const B = "http://localhost:4000/api"; const CF = "D:/claude-tmp/cookie.txt";
export let cookie = fs.existsSync(CF) ? fs.readFileSync(CF, "utf8") : "";
export const call = async (m, p, body) => {
  const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json", cookie, origin: "http://localhost:3000" }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.getSetCookie?.() ?? [];
  if (sc.length) { cookie = sc.map((c) => c.split(";")[0]).join("; "); fs.writeFileSync(CF, cookie); }
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
export const until = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return; await new Promise((r) => setTimeout(r, 3000)); } throw new Error("timeout"); };
