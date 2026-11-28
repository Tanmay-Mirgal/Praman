import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../app";
import { Tenant } from "../db/models";
import { seedDatabase } from "../seed/seed";
import { loginAgent, newStudent } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
let tenantA: string;

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
});
afterAll(stopTestDb);

describe("public proof link", () => {
  it("shows only verified skills, needs no login, and rejects a tampered link", async () => {
    const s = await newStudent(app, tenantA, "Share Sam");
    await s.put("/api/me/profile/basics").send({ name: "Share Sam", collegeEmail: "sam@college.edu", branch: "CSE", gradYear: 2026, targetRole: "Backend Developer" });
    await s.put("/api/me/profile/skills").send({ skills: [{ name: "SQL" }, { name: "Docker" }] });
    const officer = await loginAgent(app, "officer.a@demo.test");
    expect((await officer.post(`/api/officer/students/${s.id}/skills/confirm`).send({ skill: "SQL" })).status).toBe(200);

    const { token } = (await s.post("/api/me/share").send({})).body;
    const pub = await request(app).get(`/api/public/profile/${token}`); // no session cookie
    expect(pub.status).toBe(200);
    expect(pub.body.verifiedSkills.map((x: { name: string }) => x.name)).toEqual(["SQL"]);
    expect(pub.body.unverifiedCount).toBe(1);
    expect(JSON.stringify(pub.body)).not.toContain("sam@college.edu");

    const [body, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url").toString()), u: "000000000000000000000000" })).toString("base64url");
    expect((await request(app).get(`/api/public/profile/${forged}.${sig}`)).status).toBe(404);
  });
});
