import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import request from "supertest";
import mongoose, { Types } from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { runWithTenant } from "../db/context";
import { Tenant, User } from "../db/models";
import { getAuth } from "../modules/auth/betterAuth";
import { setCredential } from "../modules/auth/identity";
import { seedDatabase } from "../seed/seed";
import { loginAgent, newStudent } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
let tenantA: string;
const raw = (name: string) => mongoose.connection.collection(name);
let n = 0;
const PW = "pw12345678";

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
});
afterAll(stopTestDb);

async function mkUser(over: Record<string, unknown> = {}) {
  const u = await runWithTenant(tenantA, () => User.create({ role: "student", name: "Char User", email: `char${++n}@test.edu`, ...over }));
  await setCredential(String(u._id), await bcrypt.hash(PW, 8));
  return u;
}

describe("Better Auth against Praman's users collection (characterization)", () => {
  it("accepts a credential row written by setCredential with a bcryptjs hash", async () => {
    const u = await mkUser();
    const r = await getAuth().api.signInEmail({ body: { email: u.email!, password: PW } });
    expect(r.user.id).toBe(String(u._id));
  });

  it("rejects a wrong password", async () => {
    const u = await mkUser();
    await expect(getAuth().api.signInEmail({ body: { email: u.email!, password: "not-the-password" } })).rejects.toBeTruthy();
  });

  it("stores session.userId and account.userId as ObjectIds equal to users._id", async () => {
    const u = await mkUser();
    await getAuth().api.signInEmail({ body: { email: u.email!, password: PW } });
    const id = new Types.ObjectId(String(u._id));
    expect(await raw("ba_session").findOne({ userId: id })).toBeTruthy();
    expect(await raw("ba_account").findOne({ userId: id, providerId: "credential" })).toBeTruthy();
  });

  it("leaves users.tenantId an ObjectId after sign-in", async () => {
    const u = await mkUser();
    await getAuth().api.signInEmail({ body: { email: u.email!, password: PW } });
    const doc = await raw("users").findOne({ _id: new Types.ObjectId(String(u._id)) });
    expect(doc!.tenantId).toBeInstanceOf(Types.ObjectId);
    expect(String(doc!.tenantId)).toBe(tenantA);
  });

  it("blocks sign-in for a retired role with the message role_retired", async () => {
    const u = await mkUser({ role: "mentor" });
    await expect(getAuth().api.signInEmail({ body: { email: u.email!, password: PW } })).rejects.toMatchObject({ body: { message: "role_retired" } });
    expect(await raw("ba_session").findOne({ userId: new Types.ObjectId(String(u._id)) })).toBeNull();
  });

  it("issues sessions that last about 8 hours", async () => {
    const u = await mkUser();
    await getAuth().api.signInEmail({ body: { email: u.email!, password: PW } });
    const s = await raw("ba_session").findOne({ userId: new Types.ObjectId(String(u._id)) });
    const ms = new Date(s!.expiresAt).getTime() - Date.now();
    expect(Math.abs(ms - 8 * 3600_000)).toBeLessThan(2 * 60_000);
  });
});

const setCookies = (r: { headers: Record<string, unknown> }) => (r.headers["set-cookie"] as string[] | undefined) ?? [];
const cookiePair = (r: { headers: Record<string, unknown> }) => setCookies(r)[0].split(";")[0];

describe("email and password sessions", () => {
  it("registers a student in the chosen college with a credential row and a cookie that /me accepts", async () => {
    const res = await request(app).post("/api/auth/register").send({ name: "Reg Student", email: "Reg.Student@Test.edu", password: PW, tenantId: tenantA });
    expect(res.status).toBe(201);
    const id = res.body.user.id as string;
    const doc = await raw("users").findOne({ _id: new Types.ObjectId(id) });
    expect(doc).toMatchObject({ email: "reg.student@test.edu", role: "student" });
    expect(doc!.passwordHash).toBeUndefined();
    expect(String(doc!.tenantId)).toBe(tenantA);
    expect(await raw("ba_account").findOne({ userId: new Types.ObjectId(id), providerId: "credential" })).toBeTruthy();
    const me = await request(app).get("/api/auth/me").set("Cookie", cookiePair(res));
    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({ id, role: "student", githubConnected: false });
    expect(me.body.tenant.id).toBe(tenantA);
  });

  it("rejects a duplicate email with 409", async () => {
    const body = { name: "Dup One", email: "dup.one@test.edu", password: PW, tenantId: tenantA };
    expect((await request(app).post("/api/auth/register").send(body)).status).toBe(201);
    expect((await request(app).post("/api/auth/register").send(body)).status).toBe(409);
  });

  it("logs the seeded officer in; a wrong password and an unknown email return identical 401 bodies", async () => {
    const ok = await request(app).post("/api/auth/login").send({ email: "officer.a@demo.test", password: "demo1234" });
    expect(ok.status).toBe(200);
    expect(ok.body.user).toMatchObject({ role: "officer" });
    expect((await request(app).get("/api/auth/me").set("Cookie", cookiePair(ok))).status).toBe(200);
    const wrong = await request(app).post("/api/auth/login").send({ email: "officer.a@demo.test", password: "nope-nope-nope" });
    const unknown = await request(app).post("/api/auth/login").send({ email: "nobody@demo.test", password: "nope-nope-nope" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
    expect(setCookies(wrong)).toHaveLength(0);
  });

  it("gives a mentor with the correct password 403 role_retired and no cookie", async () => {
    const u = await mkUser({ role: "mentor" });
    const res = await request(app).post("/api/auth/login").send({ email: u.email, password: PW });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("role_retired");
    expect(setCookies(res)).toHaveLength(0);
  });

  it("ignores an old praman_session JWT", async () => {
    const old = jwt.sign({ id: "x", tenantId: tenantA, role: "officer", name: "Old" }, "test-secret");
    expect((await request(app).get("/api/auth/me").set("Cookie", `praman_session=${old}`)).status).toBe(401);
  });

  it("returns 401 and clears the cookie when the session's user row no longer exists", async () => {
    const s = await newStudent(app, tenantA, "Ghost User");
    await raw("users").deleteOne({ _id: new Types.ObjectId(s.id) });
    const res = await s.get("/api/auth/me");
    expect(res.status).toBe(401);
    expect(setCookies(res).join(";")).toMatch(/session_token=;|Max-Age=0/i);
  });

  it("revokes the session on logout, so replaying the old cookie returns 401", async () => {
    const s = await newStudent(app, tenantA, "Logout User");
    expect((await s.get("/api/auth/me")).status).toBe(200);
    expect((await s.post("/api/auth/logout")).status).toBe(200);
    expect((await s.get("/api/auth/me")).status).toBe(401);
  });

  it("keeps each college's data apart for officers of two colleges", async () => {
    const a = await loginAgent(app, "officer.a@demo.test");
    const b = await loginAgent(app, "officer.b@demo.test");
    const names = async (agent: typeof a) => ((await agent.get("/api/drives")).body.drives as { company: string }[]).map((d) => d.company);
    expect((await names(a)).every((c) => c.includes("(A)"))).toBe(true);
    expect((await names(b)).every((c) => c.includes("(B)"))).toBe(true);
  });

  it("rejects the session of an erased user on the next request", async () => {
    const s = await newStudent(app, tenantA, "Erased User");
    expect((await s.get("/api/auth/me")).status).toBe(200);
    await raw("users").updateOne({ _id: new Types.ObjectId(s.id) }, { $set: { erasedAt: new Date() } });
    expect((await s.get("/api/auth/me")).status).toBe(401);
  });
});

describe("privacy erase and export with Better Auth rows", () => {
  const oid = (id: string) => new Types.ObjectId(id);

  it("erase revokes every session and removes every account row of the student", async () => {
    const s = await newStudent(app, tenantA, "Erase Me");
    const email = (await raw("users").findOne({ _id: oid(s.id) }))!.email as string;
    const second = await request(app).post("/api/auth/login").send({ email, password: "password123" });
    await raw("ba_account").insertOne({ userId: oid(s.id), providerId: "github", accountId: "424242", accessToken: "x", createdAt: new Date(), updatedAt: new Date() });
    expect((await s.post("/api/me/erase").send({ confirm: "ERASE" })).status).toBe(200);
    expect((await s.get("/api/auth/me")).status).toBe(401);
    expect((await request(app).get("/api/auth/me").set("Cookie", cookiePair(second))).status).toBe(401);
    expect(await raw("ba_session").countDocuments({ userId: oid(s.id) })).toBe(0);
    expect(await raw("ba_account").countDocuments({ userId: oid(s.id) })).toBe(0);
  });

  it("erases a second and third student without failing on the unique email index", async () => {
    for (const name of ["Erase Two", "Erase Three"]) {
      const s = await newStudent(app, tenantA, name);
      const res = await s.post("/api/me/erase").send({ confirm: "ERASE" });
      expect(res.status).toBe(200);
      const doc = await raw("users").findOne({ _id: oid(s.id) });
      expect(doc!.erasedAt).toBeTruthy();
      expect(doc!.collegeEmail).toBeUndefined();
      expect(await raw("ba_session").countDocuments({ userId: oid(s.id) })).toBe(0);
    }
  });

  it("rejects registering a GitHub no-reply address", async () => {
    const res = await request(app).post("/api/auth/register").send({ name: "No Reply", email: "42+someone@users.noreply.github.com", password: PW, tenantId: tenantA });
    expect(res.status).toBe(400);
  });

  it("export contains no token or password fields", async () => {
    const s = await newStudent(app, tenantA, "Export Me");
    await raw("ba_account").insertOne({ userId: oid(s.id), providerId: "github", accountId: "515151", accessToken: "secret-token-value", createdAt: new Date(), updatedAt: new Date() });
    const exp = await s.get("/api/me/export");
    expect(exp.status).toBe(200);
    expect(exp.text).not.toMatch(/secret-token-value|accessToken|refreshToken|passwordHash|"password"/);
  });
});
