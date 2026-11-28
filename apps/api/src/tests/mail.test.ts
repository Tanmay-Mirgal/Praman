import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../app";
import { Drive } from "../db/models";
import { runWithTenant } from "../db/context";
import { Tenant } from "../db/models";
import { seedDatabase } from "../seed/seed";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
let officer: ReturnType<typeof request.agent>;
let officerB: ReturnType<typeof request.agent>;
let tenantA: string;

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ studentsPerTenant: 3, reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
  officer = request.agent(app);
  await officer.post("/api/auth/login").send({ email: "officer.a@demo.test", password: "demo1234" });
  officerB = request.agent(app);
  await officerB.post("/api/auth/login").send({ email: "officer.b@demo.test", password: "demo1234" });
});
afterAll(stopTestDb);

describe("simulated bulk mail + email slot agent", () => {
  let messageId: string;
  let existingDay: string;

  it("queues personalised messages without sending anything", async () => {
    const companies = (await officer.get("/api/mail/companies")).body.companies;
    expect(companies.length).toBeGreaterThanOrEqual(10);
    const c = await officer.post("/api/mail/campaigns").send({ subject: "Campus drive invitation for {{company}}", body: "Dear {{company}} team, we would like to invite you to recruit on campus." });
    expect(c.status).toBe(201);
    expect(c.body.queued).toBe(companies.length);
    const box = await officer.get("/api/mail/outbox");
    expect(box.body.stats.sent).toBe(companies.length);
    expect(box.body.stats.replied).toBe(0);
    const m = box.body.items[0];
    expect(m.subject).toContain(m.companyName);
    expect(m.body).not.toContain("{{");
    expect(m.status).toBe("sent_simulated");
    messageId = m._id;
    const audit = await officer.get("/api/audit?prefix=mail.&limit=5");
    expect(audit.body.items[0].payload.simulated).toBe(true);
  });

  it("extracts a proposed date from a reply and needs officer approval before a drive exists", async () => {
    const before = await runWithTenant(tenantA, async () => Drive.countDocuments());
    const r = await officer.post(`/api/mail/outbox/${messageId}/reply`).send({ text: "Thanks! We can visit on 14 September 2027 for the drive." });
    expect(r.status).toBe(200);
    expect(r.body.slots).toHaveLength(1);
    expect(r.body.slots[0].date).toBe("2027-09-14");
    expect(await runWithTenant(tenantA, async () => Drive.countDocuments())).toBe(before);
    expect((await officer.post(`/api/mail/outbox/${messageId}/reply`).send({ text: "again 2027-10-01" })).status).toBe(409);

    const item = (await officer.get("/api/approvals?status=pending")).body.items.find((i: { kind: string }) => i.kind === "drive_slot");
    const decided = await officer.post(`/api/approvals/${item._id}/decide`).send({ approve: true });
    expect(decided.status).toBe(200);
    expect(decided.body.driveId).toBeTruthy();
    expect(await runWithTenant(tenantA, async () => Drive.countDocuments())).toBe(before + 1);
    existingDay = "2027-09-14";
  });

  it("flags a clash with an existing drive and refuses to double-book", async () => {
    const box = await officer.get("/api/mail/outbox");
    const other = box.body.items.find((m: { status: string }) => m.status === "sent_simulated");
    const r = await officer.post(`/api/mail/outbox/${other._id}/reply`).send({ text: `We prefer ${existingDay}.` });
    expect(r.body.slots[0].clash).toBeTruthy();
    const item = (await officer.get("/api/approvals?status=pending")).body.items.find((i: { payload: { date: string } }) => i.payload.date === existingDay);
    expect(item.payload.clash).toBeTruthy();
    const refused = await officer.post(`/api/approvals/${item._id}/decide`).send({ approve: true });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe("drive_clash");
    expect((await officer.post(`/api/approvals/${item._id}/decide`).send({ approve: false })).status).toBe(200);
  });

  it("a reply with no date yields no slots; tenant B sees none of this", async () => {
    const box = await officer.get("/api/mail/outbox");
    const m = box.body.items.find((x: { status: string }) => x.status === "sent_simulated");
    const r = await officer.post(`/api/mail/outbox/${m._id}/reply`).send({ text: "Not hiring this season, sorry." });
    expect(r.body.slots).toEqual([]);
    expect((await officerB.get("/api/mail/outbox")).body.stats.sent).toBe(0);
    expect((await officerB.post(`/api/mail/outbox/${m._id}/reply`).send({ text: "hello there 2027-01-01" })).status).toBe(404);
    expect((await officer.get("/api/audit/verify")).body.valid).toBe(true);
  });
});
