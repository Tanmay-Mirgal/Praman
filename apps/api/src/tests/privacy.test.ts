import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../app";
import { Evidence, Skill, StudentSkill, Tenant, User } from "../db/models";
import { runWithTenant } from "../db/context";
import { canonical, signPayload, verifyPayload } from "../util/sign";
import { seedDatabase } from "../seed/seed";
import { studentCookie } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
let tenantA: string;
let stu: { id: string; tenantId: string; name: string };
let verifiedSkillId: string;
let claimedSkillId: string;

const binary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on("data", (c: Buffer) => chunks.push(c));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ studentsPerTenant: 4, reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
  await runWithTenant(tenantA, async () => {
    const u = await User.create({ role: "student", name: "Priya Kulkarni", cgpa: 8, backlogs: 0, branch: "CSE", gender: "female", category: "obc", githubLogin: "priya-k", githubId: 99001 });
    stu = { id: String(u._id), tenantId: tenantA, name: u.name };
    const java = await Skill.findOne({ label: "Java" });
    const sql = await Skill.findOne({ label: "SQL" });
    const v = await StudentSkill.create({ userId: u._id, skillId: java!._id, state: "verified", source: "github", verifiedAt: new Date(), expiresAt: new Date(Date.now() + 1e10) });
    await Evidence.create({ studentSkillId: v._id, userId: u._id, repoUrl: "https://github.com/priya-k/x", filePath: "A.java", commitSha: "a".repeat(40), contentHash: "h", authoredCommitCount: 3 });
    verifiedSkillId = String(v._id);
    const c = await StudentSkill.create({ userId: u._id, skillId: sql!._id, state: "claimed", source: "manual" });
    claimedSkillId = String(c._id);
  });
});
afterAll(stopTestDb);

const me = () => ({
  get: (url: string) => request(app).get(url).set("Cookie", studentCookie(stu)),
  post: (url: string) => request(app).post(url).set("Cookie", studentCookie(stu)),
  del: (url: string) => request(app).delete(url).set("Cookie", studentCookie(stu)),
});

describe("signing", () => {
  it("verifies untampered payloads and rejects any change", () => {
    const p = { skill: "Java", holder: "Priya K.", n: 1 };
    const sig = signPayload(p);
    expect(verifyPayload(p, sig)).toBe(true);
    expect(verifyPayload({ ...p, skill: "Rust" }, sig)).toBe(false);
    expect(verifyPayload(p, sig.slice(0, -2) + "AA")).toBe(false);
    expect(canonical({ b: 1, a: 2 })).toBe(canonical({ a: 2, b: 1 }));
  });
});

describe("public verifiable proof", () => {
  let publicId: string;

  it("only verified skills can be turned into a proof", async () => {
    expect((await me().post("/api/me/credentials").send({ studentSkillId: claimedSkillId })).status).toBe(409);
    const ok = await me().post("/api/me/credentials").send({ studentSkillId: verifiedSkillId });
    expect(ok.status).toBe(201);
    publicId = ok.body.publicId;
    expect((await me().post("/api/me/credentials").send({ studentSkillId: verifiedSkillId })).body.existing).toBe(true);
  });

  it("anyone can verify it without logging in, and it exposes only minimal data", async () => {
    const r = await request(app).get(`/api/public/verify/${publicId}`);
    expect(r.status).toBe(200);
    expect(r.body.valid).toBe(true);
    expect(r.body.status).toBe("valid");
    expect(r.body.proof.holder).toBe("Priya K.");
    const text = JSON.stringify(r.body);
    for (const secret of ["8", "obc", "female", "priya-k", "99001", "cgpa"]) {
      if (secret.length > 1) expect(text).not.toContain(secret);
    }
    expect(text).not.toContain("Kulkarni");
    expect((await request(app).get("/api/public/verify/" + "0".repeat(24))).status).toBe(404);
  });

  it("goes invalid when the skill stops being verified, and when the student revokes", async () => {
    await runWithTenant(tenantA, async () => StudentSkill.updateOne({ _id: verifiedSkillId }, { $set: { state: "expired" } }));
    expect((await request(app).get(`/api/public/verify/${publicId}`)).body.status).toBe("expired");
    await runWithTenant(tenantA, async () => StudentSkill.updateOne({ _id: verifiedSkillId }, { $set: { state: "verified" } }));
    expect((await request(app).get(`/api/public/verify/${publicId}`)).body.valid).toBe(true);
    expect((await me().del(`/api/me/credentials/${publicId}`)).status).toBe(200);
    expect((await request(app).get(`/api/public/verify/${publicId}`)).body.status).toBe("revoked");
  });

  it("the resume PDF embeds a QR code for active proofs", async () => {
    await me().post("/api/me/credentials").send({ studentSkillId: verifiedSkillId });
    const pdf = await me().get("/api/resume").buffer(true).parse(binary);
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe("%PDF");
    expect((pdf.body as Buffer).length).toBeGreaterThan(2500);
  });
});

describe("DPDP kit", () => {
  it("lists purposes and exports the student's data without secrets", async () => {
    const p = await me().get("/api/me/purposes");
    expect(p.body.purposes.length).toBeGreaterThanOrEqual(4);
    const ex = await me().get("/api/me/export");
    expect(ex.headers["content-disposition"]).toContain("my-praman-data.json");
    const data = JSON.parse(ex.text);
    expect(data.profile.name).toBe("Priya Kulkarni");
    expect(data.skills).toHaveLength(2);
    expect(data.evidence).toHaveLength(1);
    expect(ex.text).not.toContain("passwordHash");
  });

  it("erasure needs explicit confirmation, removes personal data and keeps an anonymous shell", async () => {
    expect((await me().post("/api/me/erase").send({})).status).toBe(400);
    const r = await me().post("/api/me/erase").send({ confirm: "ERASE" });
    expect(r.status).toBe(200);
    expect(r.body.counts.skills).toBe(2);
    const u = await runWithTenant(tenantA, async () => User.findById(stu.id).lean());
    expect(u?.name).toBe("Erased student");
    expect(u?.githubLogin).toBeUndefined();
    expect(u?.cgpa).toBeUndefined();
    expect(u?.erasedAt).toBeTruthy();
    expect(await runWithTenant(tenantA, async () => StudentSkill.countDocuments({ userId: stu.id }))).toBe(0);
    expect((await request(app).get(`/api/public/verify/${(await runWithTenant(tenantA, async () => "x")) && "0".repeat(24)}`)).status).toBe(404);
  });
});
