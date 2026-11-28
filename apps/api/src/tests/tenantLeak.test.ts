import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import mongoose, { Types } from "mongoose";
import { createApp } from "../app";
import { runWithTenant } from "../db/context";
import { tenantIdOf, unscoped } from "../db/tenantPlugin";
import { AuditLog, Decision, Drive, RuleSet, StudentSkill, Tenant, User } from "../db/models";
import { append } from "../modules/audit/audit";
import { seedDatabase } from "../seed/seed";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
let tenantA: string;
let tenantB: string;

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ studentsPerTenant: 6, reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
  tenantB = String((await Tenant.findOne({ name: "Demo College B" }))!._id);
});
afterAll(stopTestDb);

async function login(email: string) {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/login").send({ email, password: "demo1234" });
  expect(res.status).toBe(200);
  return agent;
}

describe("tenant isolation", () => {
  it("throws when querying without a tenant context", async () => {
    await expect(User.find()).rejects.toThrow(/Tenant context required/);
    await expect(StudentSkill.countDocuments()).rejects.toThrow(/Tenant context required/);
    await expect(AuditLog.aggregate([{ $match: {} }])).rejects.toThrow(/Tenant context required/);
    await expect(User.create({ role: "student", name: "x" })).rejects.toThrow(/Tenant context/);
  });

  it("tenant A context cannot read or modify tenant B documents (even by id)", async () => {
    // Collect tenant B ids with an explicit unscoped lookup.
    const bUsers = await unscoped(User.find({ tenantId: tenantB }));
    const bDrives = await unscoped(Drive.find({ tenantId: tenantB }));
    const bRules = await unscoped(RuleSet.find({ tenantId: tenantB }));
    const bAudit = await unscoped(AuditLog.find({ tenantId: tenantB }));
    expect(bUsers.length).toBeGreaterThan(0);
    expect(bDrives.length).toBeGreaterThan(0);
    expect(bRules.length).toBeGreaterThan(0);
    expect(bAudit.length).toBeGreaterThan(0);

    await runWithTenant(tenantA, async () => {
      for (const u of bUsers) expect(await User.findById(u._id)).toBeNull();
      for (const d of bDrives) expect(await Drive.findById(d._id)).toBeNull();
      for (const r of bRules) expect(await RuleSet.findById(r._id)).toBeNull();
      for (const a of bAudit) expect(await AuditLog.findById(a._id)).toBeNull();
      expect(await Decision.find({ tenantId: tenantB })).toEqual([]);
      expect(await Decision.findById(new Types.ObjectId())).toBeNull();

      const upd = await User.updateOne({ _id: bUsers[0]._id }, { $set: { name: "hacked" } });
      expect(upd.matchedCount).toBe(0);
      const del = await User.deleteMany({ _id: { $in: bUsers.map((u) => u._id) } });
      expect(del.deletedCount).toBe(0);

      // Listing returns only own tenant, aggregate included.
      const own = await User.find().lean();
      expect(own.every((u) => tenantIdOf(u) === tenantA)).toBe(true);
      const agg = await User.aggregate([{ $group: { _id: "$tenantId", n: { $sum: 1 } } }]);
      expect(agg).toHaveLength(1);
      expect(String(agg[0]._id)).toBe(tenantA);

      // Cross-tenant writes are refused.
      await expect(User.create({ role: "student", name: "x", tenantId: tenantB })).rejects.toThrow(
        /Cross-tenant/,
      );
    });
    const stillThere = await unscoped(User.findById(bUsers[0]._id));
    expect(stillThere?.name).not.toBe("hacked");
  });

  it("every tenant-scoped collection (including v2 ones) refuses unscoped reads and only returns own rows", async () => {
    const scoped = Object.values(mongoose.models).filter((m) => m.schema.path("tenantId"));
    const names = scoped.map((m) => m.modelName);
    expect(names).toEqual(expect.arrayContaining(["Application", "MockQuestion", "MockAttempt", "Company", "Campaign", "OutboxMessage", "VerifiableCredential"]));
    let withData = 0;
    for (const m of scoped) {
      await expect(m.countDocuments()).rejects.toThrow(/Tenant context/);
      const expected = await unscoped(m.countDocuments({ tenantId: tenantA }));
      const own = await runWithTenant(tenantA, async () => m.countDocuments());
      expect(own).toBe(expected);
      if (expected > 0) withData++;
    }
    expect(withData).toBeGreaterThan(10);
  });

  it("API: tenant A officer sees only tenant A audit log; B officer sees only B", async () => {
    await runWithTenant(tenantB, () => append("test", "b.only", { marker: "tenant-b-secret" }));

    const a = await login("officer.a@demo.test");
    const listA = await a.get("/api/audit?limit=200");
    expect(listA.status).toBe(200);
    expect(JSON.stringify(listA.body)).not.toContain("tenant-b-secret");
    expect(listA.body.items.every((e: { tenantId: string }) => e.tenantId === tenantA)).toBe(true);

    const b = await login("officer.b@demo.test");
    const listB = await b.get("/api/audit?limit=200");
    expect(JSON.stringify(listB.body)).toContain("tenant-b-secret");
    expect(listB.body.items.every((e: { tenantId: string }) => e.tenantId === tenantB)).toBe(true);

    // verify chains are per-tenant and valid
    expect((await a.get("/api/audit/verify")).body).toEqual({ valid: true });
    expect((await b.get("/api/audit/verify")).body).toEqual({ valid: true });
  });

  it("API: RBAC and error format", async () => {
    const anon = await request(app).get("/api/audit");
    expect(anon.status).toBe(401);
    expect(anon.body.error.code).toBe("unauthorized");

    const mentor = await login("mentor.a@demo.test");
    const res = await mentor.get("/api/audit");
    expect(res.status).toBe(403);

    const bad = await request(app).post("/api/auth/login").send({ email: "nope", password: "" });
    expect(bad.status).toBe(400);
    const wrong = await request(app)
      .post("/api/auth/login")
      .send({ email: "officer.a@demo.test", password: "wrong" });
    expect(wrong.status).toBe(401);
    expect(JSON.stringify(wrong.body)).not.toMatch(/stack|at /);
  });

  it("API: /auth/me returns own tenant name", async () => {
    const b = await login("officer.b@demo.test");
    const me = await b.get("/api/auth/me");
    expect(me.body.tenant.name).toBe("Demo College B");
    expect(mongoose.connection.readyState).toBe(1);
  });
});
