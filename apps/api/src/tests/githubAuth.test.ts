import mongoose, { Types } from "mongoose";
import request from "supertest";
import type { Request } from "express";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { runWithTenant } from "../db/context";
import { Tenant, User } from "../db/models";
import { githubToken } from "../modules/github/token";
import { seedDatabase } from "../seed/seed";
import { installFakeGithub, runGithubFlow, type FakeGithubUser } from "./fakeGithub";
import { newStudent } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
const WEB = "http://localhost:3000";
const raw = (name: string) => mongoose.connection.collection(name);
const oid = (id: string) => new Types.ObjectId(id);
let tenantA: string;
let uninstall: (() => void) | undefined;
let seq = 5000;

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
});
afterAll(stopTestDb);
afterEach(() => uninstall?.());

const gh = (over: Partial<FakeGithubUser> = {}): FakeGithubUser => {
  const id = ++seq;
  return { code: `code${id}`, id, login: `gh${id}`, email: null, emails: [], ...over };
};
const fake = (...users: FakeGithubUser[]) => {
  uninstall?.();
  uninstall = installFakeGithub(users);
};
const emailOf = async (id: string) => (await raw("users").findOne({ _id: oid(id) }))!.email as string;
const verified = (email: string) => [{ email, primary: true, verified: true }];
const linkStub = (userId: string, githubId: number) => raw("ba_account").insertOne({ userId: oid(userId), providerId: "github", accountId: String(githubId), createdAt: new Date(), updatedAt: new Date() });
const githubAccounts = (userId: string) => raw("ba_account").find({ userId: oid(userId), providerId: "github" }).toArray();
const me = (cookie: string) => request(app).get("/api/auth/me").set("Cookie", cookie);

describe("GitHub sign-in through Better Auth", () => {
  it("signs in a student already linked by GitHub id, and /me works", async () => {
    const s = await newStudent(app, tenantA, "Linked Student");
    const u = gh();
    await linkStub(s.id, u.id);
    fake(u);
    const r = await runGithubFlow(app, { code: u.code });
    expect(r.location).toBe(`${WEB}/`);
    expect(r.session).toBeTruthy();
    expect((await me(r.session!)).body.user.id).toBe(s.id);
  });

  it("links a student on first sign-in by a verified GitHub email (case-insensitive); later sign-ins use the account id", async () => {
    const s = await newStudent(app, tenantA, "Email Match");
    const u = gh({ emails: verified((await emailOf(s.id)).toUpperCase()) });
    fake(u);
    const first = await runGithubFlow(app, { code: u.code });
    expect((await me(first.session!)).body.user.id).toBe(s.id);
    expect(await githubAccounts(s.id)).toHaveLength(1);
    const again = await runGithubFlow(app, { code: u.code });
    expect((await me(again.session!)).body.user.id).toBe(s.id);
    expect(await githubAccounts(s.id)).toHaveLength(1);
  });

  it("creates no user and sends a private-email GitHub account to /login?github=no_account", async () => {
    const before = await raw("users").countDocuments();
    const u = gh();
    fake(u);
    const r = await runGithubFlow(app, { code: u.code });
    expect(r.location).toBe(`${WEB}/login?github=no_account`);
    expect(r.session).toBeUndefined();
    expect(await raw("users").countDocuments()).toBe(before);
  });

  it("never links the no-reply fallback address, even to a student who registered with it", async () => {
    const u = gh({ id: 9100, login: "victim" });
    const attacker = await request(app).post("/api/auth/register").send({ name: "Pre Register", email: `${u.id}+${u.login}@users.noreply.github.com`, password: "password123", tenantId: tenantA });
    expect(attacker.status).toBe(201);
    fake(u);
    const r = await runGithubFlow(app, { code: u.code });
    expect(r.location).toBe(`${WEB}/login?github=no_account`);
    expect(r.session).toBeUndefined();
    expect(await githubAccounts(attacker.body.user.id)).toHaveLength(0);
  });

  it("does not link or sign in an officer through GitHub, even with a matching verified email", async () => {
    const officer = (await raw("users").findOne({ email: "officer.a@demo.test" }))!;
    const u = gh({ emails: verified("officer.a@demo.test") });
    fake(u);
    const r = await runGithubFlow(app, { code: u.code });
    expect(r.location).toBe(`${WEB}/login?github=no_account`);
    expect(r.session).toBeUndefined();
    expect(await githubAccounts(String(officer._id))).toHaveLength(0);
  });

  it("gives a retired-role user no session and lands on /login?github=retired", async () => {
    const m = await runWithTenant(tenantA, () => User.create({ role: "mentor", name: "Old Mentor", email: "old.mentor@test.edu" }));
    const u = gh();
    await linkStub(String(m._id), u.id);
    fake(u);
    const r = await runGithubFlow(app, { code: u.code });
    expect(r.location).toBe(`${WEB}/login?github=retired`);
    expect(r.session).toBeUndefined();
  });

  it("redirects a callback with a wrong state to /login?github=error", async () => {
    const u = gh();
    fake(u);
    const r = await runGithubFlow(app, { code: u.code, state: "not-the-state" });
    expect(r.location).toBe(`${WEB}/login?github=error`);
    expect(r.session).toBeUndefined();
  });
});

describe("connecting GitHub while signed in", () => {
  it("links GitHub to the signed-in student and /api/github/status reports connected with the login", async () => {
    const s = await newStudent(app, tenantA, "Connector");
    const u = gh({ emails: verified("somebody.else@example.com") }); // a different address than the Praman one must not matter
    fake(u);
    const r = await runGithubFlow(app, { code: u.code, cookie: s.cookie, connect: true });
    expect(r.location).toBe(`${WEB}/onboarding?step=4&github=connected`);
    await s.post("/api/consent/grant");
    const status = await s.get("/api/github/status");
    expect(status.body).toMatchObject({ connected: true, login: u.login, consent: true });
    expect((await me(s.cookie)).body.user.githubConnected).toBe(true);
  });

  it("redirects with github=taken and changes nothing when the GitHub account belongs to another student", async () => {
    const owner = await newStudent(app, tenantA, "Owner");
    const s = await newStudent(app, tenantA, "Would Be Thief");
    const u = gh({ emails: verified("x@example.com") });
    await linkStub(owner.id, u.id);
    fake(u);
    const r = await runGithubFlow(app, { code: u.code, cookie: s.cookie, connect: true });
    expect(r.location).toBe(`${WEB}/onboarding?step=4&github=taken`);
    expect(await githubAccounts(s.id)).toHaveLength(0);
    expect(await githubAccounts(owner.id)).toHaveLength(1);
  });

  it("treats ?connect=1 without a session as a normal sign-in", async () => {
    const u = gh({ emails: verified("nobody.here@example.com") });
    fake(u);
    const r = await runGithubFlow(app, { code: u.code, connect: true });
    expect(r.location).toBe(`${WEB}/login?github=no_account`);
  });

  it("stores the token encrypted and hands the plaintext back to the server", async () => {
    const s = await newStudent(app, tenantA, "Token Student");
    const u = gh({ emails: verified("tok@example.com") });
    fake(u);
    await runGithubFlow(app, { code: u.code, cookie: s.cookie, connect: true });
    const [acct] = await githubAccounts(s.id);
    expect(acct.accessToken).toBeTruthy();
    expect(acct.accessToken).not.toBe(`tok-${u.code}`);
    expect(await githubToken({ headers: { cookie: s.cookie } } as unknown as Request)).toBe(`tok-${u.code}`);
  });

  it("removes the GitHub link when consent is revoked", async () => {
    const s = await newStudent(app, tenantA, "Revoker");
    const u = gh({ emails: verified("rev@example.com") });
    fake(u);
    await runGithubFlow(app, { code: u.code, cookie: s.cookie, connect: true });
    await s.post("/api/consent/grant");
    expect((await s.get("/api/github/status")).body.connected).toBe(true);
    expect((await s.post("/api/consent/revoke")).status).toBe(200);
    expect((await s.get("/api/github/status")).body.connected).toBe(false);
    expect(await githubAccounts(s.id)).toHaveLength(0);
  });

  it("keeps users.tenantId an ObjectId after sign-in and after connect", async () => {
    const s = await newStudent(app, tenantA, "Tenant Keeper");
    const u = gh({ emails: verified((await emailOf(s.id))) });
    fake(u);
    await runGithubFlow(app, { code: u.code });
    const c = gh({ emails: verified("keep@example.com") });
    fake(c);
    await runGithubFlow(app, { code: c.code, cookie: s.cookie, connect: true });
    const doc = await raw("users").findOne({ _id: oid(s.id) });
    expect(doc!.tenantId).toBeInstanceOf(Types.ObjectId);
    expect(String(doc!.tenantId)).toBe(tenantA);
  });
});
