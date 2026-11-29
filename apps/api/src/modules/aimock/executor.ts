import { outputsMatch, type AiMockLanguage } from "@praman/shared";
import { config } from "../../config";
import { AppError } from "../../util/errors";

/**
 * Secure code execution. Student code is NEVER run inside the API process. It is sent to an isolated execution
 * service (Piston or Judge0) that runs it in a sandbox with CPU/memory/time limits, no network, a restricted
 * filesystem and an output cap. This file is the only place that talks to that service.
 */

export type ExecStatus = "ok" | "compile_error" | "runtime_error" | "timeout" | "memory_limit" | "output_limit" | "internal_error";

export interface ExecRequest {
  language: AiMockLanguage;
  code: string;
  stdin: string;
  timeLimitMs: number;
  memoryLimitMb: number;
}
export interface ExecResult {
  status: ExecStatus;
  stdout: string;
  stderr: string;
  compileOutput: string;
  timeMs: number;
  memoryKb: number;
}
export interface Executor {
  kind: string;
  run(req: ExecRequest): Promise<ExecResult>;
  health(): Promise<boolean>;
}

export const OUTPUT_CAP = 64 * 1024; // bytes kept per stream; more is treated as an output-limit failure
const cap = (s: string) => (s.length > OUTPUT_CAP ? s.slice(0, OUTPUT_CAP) : s);

const PISTON_LANG: Record<AiMockLanguage, { language: string; file: string }> = {
  python: { language: "python", file: "main.py" },
  javascript: { language: "javascript", file: "main.js" },
  typescript: { language: "typescript", file: "main.ts" },
  java: { language: "java", file: "Main.java" },
  cpp: { language: "c++", file: "main.cpp" },
};
const JUDGE0_LANG: Record<AiMockLanguage, number> = { python: 71, javascript: 63, typescript: 74, java: 62, cpp: 54 };

async function http(url: string, init: RequestInit & { timeoutMs?: number }): Promise<Response> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), init.timeoutMs ?? 30_000);
  try {
    return await fetch(url, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Hosted Piston-compatible services (for example OnlineCompiler.io) send no separate compile stage: a compiler or syntax
 * error arrives as a non-zero exit with the compiler's message in stderr. Recognise those so they are not reported as a
 * crash. A runtime error carries a traceback or a stack trace and is not matched.
 */
const COMPILE_ERROR: Record<AiMockLanguage, RegExp> = {
  python: /^(?![\s\S]*Traceback)[\s\S]*\b(SyntaxError|IndentationError|TabError)\b/,
  javascript: /SyntaxError:[\s\S]*\b(wrapSafe|compileFunction|Module\._compile)\b/,
  typescript: /\berror TS\d+:/,
  java: /\.java:\d+: error:/,
  cpp: /(\.cpp:\d+:\d+: (fatal )?error:|undefined reference to|ld returned \d+ exit status)/,
};

export class PistonExecutor implements Executor {
  kind = "piston";
  private root: string;
  /** `base` may be a bare Piston host or a service base that already contains /api/v2 (e.g. .../api/v2/piston). */
  constructor(base: string, private apiKey = "") {
    this.root = /\/api\/v2(\/|$)/.test(base) ? base : `${base}/api/v2`;
  }
  private headers(): Record<string, string> {
    return this.apiKey ? { "Content-Type": "application/json", Authorization: this.apiKey } : { "Content-Type": "application/json" };
  }
  async health() {
    // A hosted service can drop or delay one request; the answer is cached for 30 s and gates the Start button, so ask twice before saying no.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if ((await http(`${this.root}/runtimes`, { headers: this.headers(), timeoutMs: 8000 })).ok) return true;
        return false; // an answer such as 401 will not change on a retry
      } catch {
        /* network error or timeout: try once more */
      }
    }
    return false;
  }
  async run(req: ExecRequest): Promise<ExecResult> {
    const lang = PISTON_LANG[req.language];
    const res = await http(`${this.root}/execute`, {
      method: "POST",
      headers: this.headers(),
      timeoutMs: req.timeLimitMs + 25_000,
      body: JSON.stringify({
        language: lang.language,
        version: "*",
        files: [{ name: lang.file, content: req.code }],
        stdin: req.stdin,
        // Piston refuses limits above its own server configuration (defaults: run 3000 ms, compile 10000 ms).
        run_timeout: Math.min(req.timeLimitMs, config.aimock.executor.pistonMaxRunMs),
        compile_timeout: config.aimock.executor.pistonMaxCompileMs,
        run_memory_limit: req.memoryLimitMb * 1024 * 1024,
      }),
    });
    const text = await res.text();
    if (!res.ok) throw new AppError(502, "executor_error", `Execution service error (${res.status}): ${text.slice(0, 200)}`);
    const j = JSON.parse(text) as {
      compile?: { stdout: string; stderr: string; code: number | null; output?: string };
      run: { stdout: string; stderr: string; code: number | null; signal: string | null; cpu_time?: number; wall_time?: number; memory?: number; status?: string; message?: string };
    };
    const compileFailed = j.compile && j.compile.code !== 0 && j.compile.code !== null;
    if (compileFailed) {
      return { status: "compile_error", stdout: "", stderr: "", compileOutput: cap(j.compile!.output ?? j.compile!.stderr ?? ""), timeMs: 0, memoryKb: 0 };
    }
    const run = j.run;
    if (!j.compile && run.code !== 0 && run.code !== null && COMPILE_ERROR[req.language].test(run.stderr ?? "")) {
      return { status: "compile_error", stdout: "", stderr: "", compileOutput: cap(run.stderr), timeMs: 0, memoryKb: 0 };
    }
    const timeMs = Math.round(run.cpu_time ?? run.wall_time ?? 0);
    const memoryKb = Math.round((run.memory ?? 0) / 1024);
    let status: ExecStatus = "ok";
    if (run.status === "TO" || run.signal === "SIGKILL" && (run.wall_time ?? 0) >= Math.min(req.timeLimitMs, config.aimock.executor.pistonMaxRunMs) * 0.95) status = "timeout";
    else if (run.status === "OL") status = "output_limit"; // EL (stderr limit) is a normal runtime error with a long traceback
    else if (run.status === "RE" && /memory|bad_alloc|MemoryError|heap/i.test(`${run.stderr}${run.message ?? ""}`)) status = "memory_limit";
    else if (run.code !== 0 || run.signal) status = "runtime_error";
    if (run.stdout.length > OUTPUT_CAP) status = "output_limit";
    return { status, stdout: cap(run.stdout), stderr: cap(run.stderr || run.message || ""), compileOutput: "", timeMs, memoryKb };
  }
}

export class Judge0Executor implements Executor {
  kind = "judge0";
  constructor(private base: string, private key: string, private keyHeader: string, private host: string) {}
  private headers() {
    const h: Record<string, string> = { "Content-Type": "application/json" };
    if (this.key) h[this.keyHeader] = this.key;
    if (this.host) h["X-RapidAPI-Host"] = this.host;
    return h;
  }
  async health() {
    try {
      return (await http(`${this.base}/about`, { headers: this.headers(), timeoutMs: 4000 })).ok;
    } catch {
      return false;
    }
  }
  async run(req: ExecRequest): Promise<ExecResult> {
    const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
    const un = (s: string | null | undefined) => (s ? Buffer.from(s, "base64").toString("utf8") : "");
    const res = await http(`${this.base}/submissions?base64_encoded=true&wait=true`, {
      method: "POST",
      headers: this.headers(),
      timeoutMs: req.timeLimitMs + 30_000,
      body: JSON.stringify({
        source_code: b64(req.code),
        language_id: JUDGE0_LANG[req.language],
        stdin: b64(req.stdin),
        cpu_time_limit: req.timeLimitMs / 1000,
        wall_time_limit: (req.timeLimitMs / 1000) * 3,
        memory_limit: req.memoryLimitMb * 1024,
        enable_network: false,
        max_file_size: 1024,
      }),
    });
    const text = await res.text();
    if (!res.ok) throw new AppError(502, "executor_error", `Execution service error (${res.status}): ${text.slice(0, 200)}`);
    const j = JSON.parse(text) as { stdout?: string; stderr?: string; compile_output?: string; message?: string; status: { id: number }; time?: string; memory?: number };
    const id = j.status.id;
    const map: Record<number, ExecStatus> = { 3: "ok", 4: "ok", 5: "timeout", 6: "compile_error", 13: "internal_error", 14: "internal_error" };
    const status: ExecStatus = id >= 7 && id <= 12 ? (/memory/i.test(un(j.stderr)) ? "memory_limit" : "runtime_error") : (map[id] ?? "internal_error");
    return {
      status,
      stdout: cap(un(j.stdout)),
      stderr: cap(un(j.stderr) || un(j.message)),
      compileOutput: cap(un(j.compile_output)),
      timeMs: Math.round(Number(j.time ?? 0) * 1000),
      memoryKb: j.memory ?? 0,
    };
  }
}

let executor: Executor | null = null;
let injected = false;
/** Tests inject a fake sandbox; pass null to restore the configured one. */
export function setExecutor(e: Executor | null): void {
  executor = e;
  injected = e !== null;
}

export function getExecutor(): Executor | null {
  if (injected) return executor;
  if (executor) return executor;
  const c = config.aimock.executor;
  if (c.kind === "piston" && c.pistonUrl) executor = new PistonExecutor(c.pistonUrl.replace(/\/$/, ""), c.pistonApiKey);
  else if (c.kind === "judge0" && c.judge0Url) executor = new Judge0Executor(c.judge0Url.replace(/\/$/, ""), c.judge0Key, c.judge0KeyHeader, c.judge0Host);
  return executor;
}

export function requireExecutor(): Executor {
  const e = getExecutor();
  if (!e) throw new AppError(503, "executor_not_configured", "The code execution service is not configured. Set PISTON_URL (or JUDGE0_URL) on the API server. See docs/AI_MOCK_INTERVIEW.md.");
  return e;
}

let healthAt = 0;
let healthy = false;
export async function executorStatus(): Promise<{ configured: boolean; kind: string | null; reachable: boolean }> {
  const e = getExecutor();
  if (!e) return { configured: false, kind: null, reachable: false };
  if (Date.now() - healthAt > 30_000) {
    healthy = await e.health();
    healthAt = Date.now();
  }
  return { configured: true, kind: e.kind, reachable: healthy };
}

// ---------------------------------------------------------------- is the runner actually working?

/** One line per language, each printing "ok". The trailing marker lets the test fake recognise it. */
const SANITY: Record<AiMockLanguage, string> = {
  python: 'print("ok")  # SANDBOX_OK',
  javascript: 'console.log("ok"); // SANDBOX_OK',
  typescript: 'console.log("ok"); // SANDBOX_OK',
  java: 'public class Main { public static void main(String[] a) { System.out.println("ok"); } } // SANDBOX_OK',
  cpp: '#include <iostream>\nint main() { std::cout << "ok\\n"; } // SANDBOX_OK',
};
const sanityPassedAt = new Map<string, number>();
export const resetSandboxCheck = () => sanityPassedAt.clear();

/**
 * Runs a one-line program before Round 2 starts. "Reachable" is not enough: a runner can answer yet be unable to execute
 * anything (a rejected key, a sandbox that cannot start). Fails at once with a clear 503 instead of leaving the student
 * on a loading skeleton. A pass is remembered for a minute; a failure never is.
 */
export async function assertSandboxWorks(ex: Executor, language: AiMockLanguage): Promise<void> {
  const key = `${ex.kind}:${language}`;
  if (Date.now() - (sanityPassedAt.get(key) ?? 0) < 60_000) return;
  let why: string;
  try {
    const r = await ex.run({ language, code: SANITY[language], stdin: "", timeLimitMs: 3000, memoryLimitMb: 256 });
    if (r.status === "ok" && /\bok\b/.test(r.stdout)) return void sanityPassedAt.set(key, Date.now());
    why = (r.compileOutput || r.stderr || r.status).trim();
  } catch (e) {
    why = e instanceof Error ? e.message : String(e);
  }
  throw new AppError(503, "executor_unavailable", `Code runner isn't working (${why.replace(/\s+/g, " ").slice(0, 160)}). Try again in a moment, or skip this round.`);
}

// ---------------------------------------------------------------- running a test set

export interface TestIn { input: string; expected: string }
export interface TestRun {
  index: number;
  passed: boolean;
  status: ExecStatus | "not_run";
  timeMs: number;
  memoryKb: number;
  stdout: string;
  stderr: string;
}
export interface TestSetResult {
  compile: { ok: boolean; output: string };
  results: TestRun[];
  passed: number;
  total: number;
  maxTimeMs: number;
  maxMemoryKb: number;
}

export async function runTests(
  ex: Executor,
  opts: { language: AiMockLanguage; code: string; tests: TestIn[]; timeLimitMs: number; memoryLimitMb: number; concurrency?: number },
): Promise<TestSetResult> {
  const { tests } = opts;
  const results: TestRun[] = tests.map((_, index) => ({ index, passed: false, status: "not_run", timeMs: 0, memoryKb: 0, stdout: "", stderr: "" }));
  const one = async (i: number): Promise<ExecResult> =>
    ex.run({ language: opts.language, code: opts.code, stdin: tests[i].input, timeLimitMs: opts.timeLimitMs, memoryLimitMb: opts.memoryLimitMb });
  const apply = (i: number, r: ExecResult) => {
    const passed = r.status === "ok" && outputsMatch(r.stdout, tests[i].expected);
    results[i] = { index: i, passed, status: r.status, timeMs: r.timeMs, memoryKb: r.memoryKb, stdout: r.stdout, stderr: r.stderr };
  };
  if (!tests.length) return { compile: { ok: true, output: "" }, results, passed: 0, total: 0, maxTimeMs: 0, maxMemoryKb: 0 };

  // The first run doubles as the compile check: a compile error ends the set without wasting the other runs.
  const first = await one(0);
  if (first.status === "compile_error") {
    for (let i = 0; i < tests.length; i++) results[i] = { ...results[i], status: "compile_error" };
    return { compile: { ok: false, output: first.compileOutput }, results, passed: 0, total: tests.length, maxTimeMs: 0, maxMemoryKb: 0 };
  }
  apply(0, first);
  const rest = Array.from({ length: tests.length - 1 }, (_, k) => k + 1);
  const workers = Array.from({ length: Math.min(opts.concurrency ?? 3, rest.length) }, async () => {
    for (;;) {
      const i = rest.shift();
      if (i === undefined) return;
      try {
        apply(i, await one(i));
      } catch {
        results[i] = { ...results[i], status: "internal_error" };
      }
    }
  });
  await Promise.all(workers);
  return {
    compile: { ok: true, output: "" },
    results,
    passed: results.filter((r) => r.passed).length,
    total: tests.length,
    maxTimeMs: Math.max(0, ...results.map((r) => r.timeMs)),
    maxMemoryKb: Math.max(0, ...results.map((r) => r.memoryKb)),
  };
}
