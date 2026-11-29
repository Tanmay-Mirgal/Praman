import { afterEach, describe, expect, it, vi } from "vitest";
import { assertSandboxWorks, PistonExecutor, resetSandboxCheck, type ExecRequest, type Executor } from "../modules/aimock/executor";
import { AppError } from "../util/errors";

const req = (over: Partial<ExecRequest> = {}): ExecRequest => ({ language: "python", code: "x", stdin: "", timeLimitMs: 3000, memoryLimitMb: 128, ...over });
const ran = { stdout: "", stderr: "", code: 0, signal: null as string | null };

/** Replaces fetch for one test and records every call. */
function stubFetch(reply: (url: string, init: RequestInit) => { status?: number; body: unknown }) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const r = reply(url, init);
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  });
  return calls;
}
afterEach(() => {
  vi.unstubAllGlobals();
  resetSandboxCheck();
});

describe("Piston client: hosted, Piston-compatible service", () => {
  it("sends the API key as the Authorization header on /runtimes and /execute, and only when a key is set", async () => {
    const calls = stubFetch((url) => ({ body: url.endsWith("/runtimes") ? [] : { run: { ...ran, stdout: "ok\n" } } }));
    const keyed = new PistonExecutor("https://api.onlinecompiler.io/api/v2/piston", "secret-key");
    await keyed.health();
    await keyed.run(req());
    expect(calls.map((c) => (c.init.headers as Record<string, string>).Authorization)).toEqual(["secret-key", "secret-key"]);
    calls.length = 0;
    const plain = new PistonExecutor("http://localhost:2000");
    await plain.health();
    await plain.run(req());
    expect(calls.every((c) => !("Authorization" in (c.init.headers as Record<string, string>)))).toBe(true);
  });

  it("builds the endpoint from either a bare host or a base that already contains /api/v2", async () => {
    const calls = stubFetch(() => ({ body: { run: ran } }));
    await new PistonExecutor("https://api.onlinecompiler.io/api/v2/piston", "k").run(req());
    await new PistonExecutor("http://localhost:2000").run(req());
    expect(calls.map((c) => c.url)).toEqual(["https://api.onlinecompiler.io/api/v2/piston/execute", "http://localhost:2000/api/v2/execute"]);
  });

  it("an unauthorised health check is unhealthy", async () => {
    stubFetch(() => ({ status: 401, body: { message: "unauthorised" } }));
    expect(await new PistonExecutor("https://api.onlinecompiler.io/api/v2/piston", "bad").health()).toBe(false);
  });

  it("one slow or dropped health request does not mark a working runner as unreachable", async () => {
    let n = 0;
    vi.stubGlobal("fetch", async () => {
      if (++n === 1) throw new TypeError("fetch failed");
      return new Response("[]", { status: 200 });
    });
    expect(await new PistonExecutor("https://api.onlinecompiler.io/api/v2/piston", "k").health()).toBe(true);
    expect(n).toBe(2);
  });

  const compileFails: Array<[string, ExecRequest["language"], string]> = [
    ["python", "python", '  File "main.py", line 1\n    print("a"\n         ^\nSyntaxError: \'(\' was never closed\n'],
    ["python indentation", "python", '  File "main.py", line 2\n    x = 1\nIndentationError: unexpected indent\n'],
    ["javascript", "javascript", "/piston/jobs/1/main.js:1\nlet = = 2\n    ^\n\nSyntaxError: Unexpected token '='\n    at wrapSafe (node:internal/modules/cjs/loader:1378:20)\n"],
    ["java", "java", "Main.java:3: error: ';' expected\n        int x = 1\n                 ^\n1 error\n"],
    ["c++", "cpp", "main.cpp: In function 'int main()':\nmain.cpp:3:5: error: 'y' was not declared in this scope\n"],
    ["typescript", "typescript", "main.ts(1,7): error TS2322: Type 'string' is not assignable to type 'number'.\n"],
  ];
  it.each(compileFails)("classifies a %s compile error as compile_error when the service sends no compile stage", async (_n, language, stderr) => {
    stubFetch(() => ({ body: { run: { ...ran, code: 1, stderr } } }));
    const r = await new PistonExecutor("https://api.onlinecompiler.io/api/v2/piston", "k").run(req({ language }));
    expect(r.status).toBe("compile_error");
    expect(r.compileOutput).toContain(stderr.trim().split("\n")[0].trim().slice(0, 12));
  });

  it("a runtime error with a traceback stays a runtime_error", async () => {
    stubFetch(() => ({ body: { run: { ...ran, code: 1, stderr: 'Traceback (most recent call last):\n  File "main.py", line 2, in <module>\nZeroDivisionError: division by zero\n' } } }));
    expect((await new PistonExecutor("http://x").run(req())).status).toBe("runtime_error");
  });

  it("still honours a separate compile stage when the service sends one", async () => {
    stubFetch(() => ({ body: { compile: { stdout: "", stderr: "boom", code: 1, output: "boom" }, run: ran } }));
    expect(await new PistonExecutor("http://x").run(req({ language: "java" }))).toMatchObject({ status: "compile_error", compileOutput: "boom" });
  });
});

describe("sandbox sanity check", () => {
  const fake = (run: Executor["run"]): Executor => ({ kind: "fake-check", health: async () => true, run });
  const okRun: Executor["run"] = async () => ({ status: "ok", stdout: "ok\n", stderr: "", compileOutput: "", timeMs: 1, memoryKb: 1 });

  it("passes when a one-line program prints ok", async () => {
    await expect(assertSandboxWorks(fake(okRun), "python")).resolves.toBeUndefined();
  });
  it.each([
    ["clone failed", async () => ({ status: "runtime_error" as const, stdout: "", stderr: "Cannot run proxy, clone failed: Invalid argument", compileOutput: "", timeMs: 0, memoryKb: 0 })],
    ["unauthorised", async () => { throw new AppError(502, "executor_error", "Execution service error (401): unauthorised"); }],
    ["unreachable", async () => { throw new TypeError("fetch failed"); }],
    ["wrong output", async () => ({ status: "ok" as const, stdout: "", stderr: "", compileOutput: "", timeMs: 0, memoryKb: 0 })],
  ])("fails fast with a clear message when the runner is %s", async (_n, run) => {
    const err = await assertSandboxWorks(fake(run), "javascript").catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ status: 503, code: "executor_unavailable" });
    expect(err.message).toContain("Code runner isn't working");
  });
  it("remembers a pass for a minute, but never remembers a failure", async () => {
    let calls = 0;
    const flaky = fake(async (r) => (++calls === 1 ? Promise.reject(new Error("down")) : okRun(r)));
    await expect(assertSandboxWorks(flaky, "python")).rejects.toThrow();
    await assertSandboxWorks(flaky, "python");
    await assertSandboxWorks(flaky, "python");
    expect(calls).toBe(2);
  });
});
