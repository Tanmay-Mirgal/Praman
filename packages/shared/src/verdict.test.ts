import { describe, expect, it } from "vitest";
import { verdictOf } from "./verdict";

const ok = { ok: true };
const pass = { passed: true, status: "ok" };

describe("verdictOf", () => {
  it("compile failure wins over everything", () => {
    expect(verdictOf({ ok: false }, [{ passed: false, status: "compile_error" }, pass])).toBe("Compilation Error");
  });
  it("all tests passed is Accepted", () => {
    expect(verdictOf(ok, [pass, pass])).toBe("Accepted");
  });
  it("the first failing test decides the verdict", () => {
    expect(verdictOf(ok, [pass, { passed: false, status: "timeout" }, { passed: false, status: "runtime_error" }])).toBe("Time Limit Exceeded");
    expect(verdictOf(ok, [{ passed: false, status: "runtime_error" }, { passed: false, status: "timeout" }])).toBe("Runtime Error");
    expect(verdictOf(ok, [{ passed: false, status: "output_limit" }])).toBe("Runtime Error");
    expect(verdictOf(ok, [{ passed: false, status: "internal_error" }])).toBe("Runtime Error");
    expect(verdictOf(ok, [{ passed: false, status: "memory_limit" }])).toBe("Memory Limit Exceeded");
    expect(verdictOf(ok, [pass, { passed: false, status: "ok" }])).toBe("Wrong Answer");
  });
  it("zero results is never Accepted", () => {
    expect(verdictOf(ok, [])).toBe("Wrong Answer");
  });
});
