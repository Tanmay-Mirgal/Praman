import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Tenant } from "../db/models";
import { runWithTenant } from "../db/context";
import { append, verifyChain, tamperOldEntry } from "../modules/audit/audit";
import { startTestDb, stopTestDb } from "./testDb";

let tenantId: string;

beforeAll(async () => {
  await startTestDb();
  tenantId = String((await Tenant.create({ name: "Audit College" }))._id);
});
afterAll(stopTestDb);

describe("audit hash chain", () => {
  it("valid chain verifies, tampering is detected at the right seq", async () => {
    await runWithTenant(tenantId, async () => {
      expect(await verifyChain()).toEqual({ valid: true });
      for (let i = 1; i <= 5; i++) await append("tester", `action.${i}`, { i });
      await append("tester", "empty.payload"); // {} payload must still verify
      expect(await verifyChain()).toEqual({ valid: true });

      const t = await tamperOldEntry();
      expect(t).not.toBeNull();
      const result = await verifyChain();
      expect(result.valid).toBe(false);
      expect(result.brokenAtSeq).toBe(t!.seq);
    });
  });

  it("assigns monotonic seq under concurrent appends", async () => {
    const other = String((await Tenant.create({ name: "Concurrent College" }))._id);
    await runWithTenant(other, async () => {
      await Promise.all(Array.from({ length: 10 }, (_, i) => append("t", "c", { i })));
      expect(await verifyChain()).toEqual({ valid: true });
    });
  });

  it("refuses to append without tenant context", async () => {
    await expect(append("x", "y")).rejects.toThrow(/Tenant context/);
  });
});
