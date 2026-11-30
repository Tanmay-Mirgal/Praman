// Moves the demo student's mock interview to the state a scene needs. Usage: npx tsx src/advance.ts aptitude|coding|lobby|end
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { paths } from "./schema";

const API = "http://localhost:4000/api/aimock";
const statePath = path.join(paths.cache, "demo-state.json");
const state = JSON.parse(readFileSync(statePath, "utf8"));
const cookie = JSON.parse(readFileSync(state.studentStorage, "utf8")).cookies.map((c: any) => `${c.name}=${c.value}`).join("; ");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function call(method: string, url: string, body?: unknown) {
  const r = await fetch(API + url, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = (await r.json().catch(() => ({}))) as any;
  if (!r.ok) throw new Error(`${method} ${url} -> ${r.status} ${JSON.stringify(j).slice(0, 300)}`);
  return j;
}
async function waitFor(id: string, ok: string[], ms = 120_000) {
  const t = Date.now();
  for (;;) {
    const { session } = await call("GET", `/sessions/${id}`);
    if (ok.includes(session.state)) return session;
    if (["FAILED", "INTERRUPTED", "ABANDONED", "EXPIRED"].includes(session.state)) throw new Error(`session ${session.state}`);
    if (Date.now() - t > ms) throw new Error(`timeout in ${session.state}`);
    await sleep(1500);
  }
}
const ISLANDS = `import sys


def solve(lines):
    n, m = map(int, lines[0].split())
    grid = [lines[i + 1].split() for i in range(n)]
    seen = set()
    count = 0
    for r in range(n):
        for c in range(m):
            if grid[r][c] == "1" and (r, c) not in seen:
                count += 1
                stack = [(r, c)]
                seen.add((r, c))
                while stack:
                    x, y = stack.pop()
                    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        nx, ny = x + dx, y + dy
                        if 0 <= nx < n and 0 <= ny < m and grid[nx][ny] == "1" and (nx, ny) not in seen:
                            seen.add((nx, ny))
                            stack.append((nx, ny))
    return str(count)


if __name__ == "__main__":
    print(solve(sys.stdin.read().splitlines()))
`;
const solPath = path.join(paths.cache, "solution.py");
const stage = process.argv[2];
if (stage === "aptitude") {
  const meta = await call("GET", "/meta");
  console.log("services", JSON.stringify(meta.services), "roles", meta.roles.join(","));
  const role = meta.roles.find((r: string) => /full-stack/i.test(r)) ?? meta.roles[0];
  const { session } = await call("POST", "/sessions", { abandonExisting: true, config: { role, difficulty: meta.difficulties[0], persona: "senior-swe", language: "python", length: "short" } });
  state.sessionId = session.id ?? session._id;
  writeFileSync(statePath, JSON.stringify(state, null, 2));
  await call("POST", `/sessions/${state.sessionId}/aptitude/start`);
  const s = await waitFor(state.sessionId, ["APTITUDE_IN_PROGRESS"]);
  console.log("ready", s.state, state.sessionId);
} else if (stage === "coding") {
  const id = state.sessionId;
  const apt = await call("GET", `/sessions/${id}/aptitude`);
  const qs: any[] = apt.questions ?? [];
  for (const q of qs.slice(0, Math.ceil(qs.length * 0.7))) await call("PUT", `/sessions/${id}/aptitude/answers/${q.qid}`, { selected: qs.indexOf(q) % 4, timeSpentSec: 20 });
  await call("POST", `/sessions/${id}/aptitude/submit`);
  await call("POST", `/sessions/${id}/coding/start`);
  const s = await waitFor(id, ["CODING_IN_PROGRESS"]);
  console.log("ready", s.state);
  const cod = await call("GET", `/sessions/${id}/coding`);
  writeFileSync(path.join(paths.cache, "challenge.json"), JSON.stringify(cod.challenges ?? cod.items ?? [], null, 1));
} else if (stage === "lobby") {
  const id = state.sessionId;
  const cod = await call("GET", `/sessions/${id}/coding`);
  for (const ch of (cod.challenges ?? cod.items ?? []) as any[]) {
    console.log("challenge", ch.id ?? ch.cid, ch.title);
    const sol = existsSync(solPath) ? readFileSync(solPath, "utf8") : /island/i.test(ch.title ?? "") ? ISLANDS : null;
    if (sol) await call("POST", `/sessions/${id}/coding/${ch.id ?? ch.cid}/submit`, { language: "python", code: sol });
  }
  await call("POST", `/sessions/${id}/coding/finish`);
  await call("POST", `/sessions/${id}/interview/lobby`);
  console.log("ready", (await waitFor(id, ["INTERVIEW_LOBBY"])).state);
} else if (stage === "end") {
  const id = state.sessionId;
  await call("POST", `/sessions/${id}/interview/end`);
  console.log("ready", (await waitFor(id, ["COMPLETED"], 180_000)).state);
} else throw new Error("stage: aptitude|coding|lobby|end");
