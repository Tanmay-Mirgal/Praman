import bcrypt from "bcryptjs";
import mongoose, { Types } from "mongoose";
import request from "supertest";
import type { Request } from "express";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { runWithTenant } from "../db/context";
import { Tenant, User } from "../db/models";
import { githubToken } from "../modules/github/token";
import { migrateAuth } from "../scripts/migrateAuth";
import { seedDatabase } from "../seed/seed";
import { installFakeGithub, runGithubFlow } from "./fakeGithub";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
const raw = (name: string) => mongoose.connection.collection(name);
const oid = (id: string) => new Types.ObjectId(id);
let tenantA: string;
let uninstall: (() => void) | undefined;
let n = 0;

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
});
afterAll(stopTestDb);
afterEach(() => uninstall?.());

/** A user as the old code stored them: bcrypt hash on the document, GitHub id on the document, no Better Auth rows. */
const legacyUser = (over: Record<string, unknown> = {}) =>
  runWithTenant(tenantA, async () => User.create({ role: "student", name: "Legacy", email: `legacy${++n}@test.edu`, passwordHash: await bcrypt.hash("oldpass123", 8), ...over }));

describe("migrateAuth", () => {
  it("lets a legacy user with only a passwordHash log in", async () => {
    const u = await legacyUser();
    expect((await request(app).post("/api/auth/login").send({ email: u.email, password: "oldpass123" })).status).toBe(401);
    await migrateAuth();
    expect((await request(app).post("/api/auth/login").send({ email: u.email, password: "oldpass123" })).status).toBe(200);
  });

  it("does nothing the second time", async () => {
    await legacyUser({ githubId: 700001, githubLogin: "twice" });
    await migrateAuth();
    expect(await migrateAuth()).toEqual({ credentials: 0, githubStubs: 0, orphans: 0 });
  });

  it("keeps GitHub sign-in for a legacy githubId: the same user signs in through the stub", async () => {
    const u = await legacyUser({ githubId: 700002, githubLogin: "legacygh" });
    await migrateAuth();
    uninstall = installFakeGithub([{ code: "legacy-code", id: 700002, login: "legacygh", email: null, emails: [] }]);
    const before = await raw("users").countDocuments();
    const r = await runGithubFlow(app, { code: "legacy-code" });
    expect(r.session).toBeTruthy();
    const me = await request(app).get("/api/auth/me").set("Cookie", r.session!);
    expect(me.body.user.id).toBe(String(u._id));
    expect(await raw("users").countDocuments()).toBe(before);
  });

  it("removes rows left by the old bridge (pointing at a user that no longer exists) so they cannot block GitHub", async () => {
    const u = await legacyUser({ githubId: 700020, githubLogin: "orphaned" });
    const ghost = new Types.ObjectId();
    await raw("ba_account").insertOne({ userId: ghost, providerId: "github", accountId: "700020", accessToken: "plaintext-token", createdAt: new Date(), updatedAt: new Date() });
    await raw("ba_session").insertOne({ userId: ghost, token: "ghost-session", expiresAt: new Date(Date.now() + 1e6), createdAt: new Date(), updatedAt: new Date() });
    const out = await migrateAuth();
    expect(out.orphans).toBeGreaterThanOrEqual(2);
    expect(await raw("ba_account").countDocuments({ userId: ghost })).toBe(0);
    expect(await raw("ba_session").countDocuments({ userId: ghost })).toBe(0);
    uninstall = installFakeGithub([{ code: "orphan-code", id: 700020, login: "orphaned", email: null, emails: [] }]);
    const r = await runGithubFlow(app, { code: "orphan-code" });
    expect((await request(app).get("/api/auth/me").set("Cookie", r.session!)).body.user.id).toBe(String(u._id));
  });

  it("makes a stub count as not connected until a token exists", async () => {
    const u = await legacyUser({ githubId: 700003, githubLogin: "stubonly" });
    await migrateAuth();
    const login = await request(app).post("/api/auth/login").send({ email: u.email, password: "oldpass123" });
    const cookie = (login.headers["set-cookie"] as unknown as string[])[0].split(";")[0];
    expect(await githubToken({ headers: { cookie } } as unknown as Request)).toBeNull();
    expect((await request(app).get("/api/github/status").set("Cookie", cookie)).body.connected).toBe(false);
  });

  it("leaves passwordHash in place so a rollback still works", async () => {
    const u = await legacyUser();
    await migrateAuth();
    expect((await raw("users").findOne({ _id: oid(String(u._id)) }))!.passwordHash).toBeTruthy();
  });
});
