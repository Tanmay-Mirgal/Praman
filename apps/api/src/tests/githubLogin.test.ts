import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { User, Tenant } from "../db/models";
import { unscoped } from "../db/tenantPlugin";
import { resolveGithubUser } from "../modules/auth/githubLogin";
import { seedDatabase } from "../seed/seed";
import { newStudent } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
let tenantA: string;
let tenantB: string;

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
  tenantB = String((await Tenant.findOne({ name: "Demo College B" }))!._id);
});
afterAll(stopTestDb);

const emailOf = async (id: string) => (await unscoped(User.findById(id)))!.email as string;
let n = 1000;
const gh = (over: Partial<{ id: number; login: string; verifiedEmails: string[] }> = {}) => ({ id: ++n, login: `gh${n}`, name: null, verifiedEmails: [], ...over });

describe("GitHub sign-in resolution", () => {
  it("signs in the student who already linked this GitHub id", async () => {
    const s = await newStudent(app, tenantA, "Linked Student");
    const id = gh();
    await unscoped(User.updateOne({ _id: s.id }, { $set: { githubId: id.id, githubLogin: id.login } }));
    const out = await resolveGithubUser(id, null);
    expect(out).toMatchObject({ kind: "signed_in", userId: s.id, tenantId: tenantA, linked: false });
  });

  it("links a registered student on first GitHub sign-in when GitHub reports their address as verified", async () => {
    const s = await newStudent(app, tenantB, "Email Match");
    const id = gh({ verifiedEmails: [(await emailOf(s.id)).toUpperCase()] });
    const out = await resolveGithubUser(id, null);
    expect(out).toMatchObject({ kind: "signed_in", userId: s.id, tenantId: tenantB, linked: true });
    expect((await unscoped(User.findById(s.id)))!.githubId).toBe(id.id);
    expect(await resolveGithubUser(id, null)).toMatchObject({ kind: "signed_in", userId: s.id, linked: false });
  });

  it("does not link by an address GitHub has not verified, and creates no account", async () => {
    const s = await newStudent(app, tenantA, "Unverified");
    const before = await unscoped(User.countDocuments({}));
    expect(await resolveGithubUser(gh({ verifiedEmails: [] }), null)).toEqual({ kind: "no_account" });
    expect(await unscoped(User.countDocuments({}))).toBe(before);
    expect((await unscoped(User.findById(s.id)))!.githubId).toBeUndefined();
  });

  it("refuses to relink a student who already has a different GitHub account", async () => {
    const s = await newStudent(app, tenantA, "Already Linked");
    await unscoped(User.updateOne({ _id: s.id }, { $set: { githubId: 5, githubLogin: "other" } }));
    const out = await resolveGithubUser(gh({ verifiedEmails: [await emailOf(s.id)] }), null);
    expect(out).toEqual({ kind: "taken" });
    expect((await unscoped(User.findById(s.id)))!.githubId).toBe(5);
  });

  it("connect mode attaches GitHub to the signed-in student and rejects an id owned by someone else", async () => {
    const a = await newStudent(app, tenantA, "Connector");
    const b = await newStudent(app, tenantA, "Owner");
    const id = gh();
    await unscoped(User.updateOne({ _id: b.id }, { $set: { githubId: id.id, githubLogin: id.login } }));
    expect(await resolveGithubUser(id, { id: a.id, tenantId: tenantA, role: "student" })).toEqual({ kind: "taken" });
    const fresh = gh();
    expect(await resolveGithubUser(fresh, { id: a.id, tenantId: tenantA, role: "student" })).toMatchObject({ kind: "connected", userId: a.id });
    expect((await unscoped(User.findById(a.id)))!.githubLogin).toBe(fresh.login);
  });
});

describe("GitHub sign-in endpoint", () => {
  it("starts the Better Auth handshake (redirect to GitHub with a state cookie), or says it is not configured", async () => {
    const { default: request } = await import("supertest");
    const { githubLoginConfigured } = await import("../modules/auth/betterAuth");
    const r = await request(app).get("/api/auth/github");
    if (!githubLoginConfigured()) {
      expect(r.status).toBe(503);
      return;
    }
    expect(r.status).toBe(302);
    const to = new URL(r.headers.location);
    expect(to.host).toBe("github.com");
    expect(to.searchParams.get("state")).toBeTruthy();
    expect(to.searchParams.get("redirect_uri")).toMatch(/\/api\/auth\/callback\/github$/);
    expect(to.searchParams.get("scope")).toContain("user:email");
    expect((r.headers["set-cookie"] as unknown as string[]).join(";")).toContain("better-auth");
  });
});
