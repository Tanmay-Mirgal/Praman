import { describe, expect, it } from "vitest";
import { nextSignoff, SIGNOFF_NOTE_MAX } from "./signoff";

describe("sign-off request states", () => {
  it("a pending request can be approved, declined or withdrawn", () => {
    expect(nextSignoff("pending", "approve")).toBe("approved");
    expect(nextSignoff("pending", "decline")).toBe("declined");
    expect(nextSignoff("pending", "withdraw")).toBe("withdrawn");
  });
  it("a decided request can never change", () => {
    for (const s of ["approved", "declined", "withdrawn"] as const)
      for (const e of ["approve", "decline", "withdraw"] as const) expect(() => nextSignoff(s, e)).toThrow(/already/);
  });
  it("notes are capped at 500 characters", () => {
    expect(SIGNOFF_NOTE_MAX).toBe(500);
  });
});
