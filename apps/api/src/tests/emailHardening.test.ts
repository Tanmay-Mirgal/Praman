import { describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { Application, Drive } from "../db/models";
import { resolveEmailMode } from "../modules/email/mailer";
import { loginAgent } from "./helpers";
import { useMockHarness } from "./aimockHarness";

describe("email mode", () => {
  it("real SMTP needs a host and a from address", () => {
    expect(resolveEmailMode({ host: "smtp.x.com", from: "a@x.com" })).toBe("smtp");
    expect(resolveEmailMode({ host: "smtp.x.com", from: "" })).toBe("none");
    expect(resolveEmailMode({})).toBe("none");
  });
  it("the log transport is for development only and is refused in production", () => {
    expect(resolveEmailMode({ transport: "log", nodeEnv: "development" })).toBe("log");
    expect(resolveEmailMode({ transport: "log", nodeEnv: "production" })).toBe("none");
    expect(resolveEmailMode({ transport: "log", nodeEnv: "production", host: "smtp.x.com", from: "a@x.com" })).toBe("smtp");
  });
});

describe("applicants list", () => {
  const h = useMockHarness();
  async function queriesFor(count: number) {
    const drive = await h.inTenant(() => Drive.create({ company: `Q${count}`, roleTitle: "SDE", status: "published", deadline: new Date(Date.now() + 864e5), requiredSkills: ["React"], preferredSkills: [] }));
    for (let i = 0; i < count; i++) {
      const s = await h.student(`Batch Bee ${count} ${i}`);
      await s.put("/api/me/profile/skills").send({ skills: [{ name: "React" }] });
      await h.inTenant(() => Application.create({ userId: s.id, driveId: drive._id, stage: "applied", stageHistory: [] }));
    }
    const o = await loginAgent(h.app, "officer.a@demo.test");
    let n = 0;
    mongoose.set("debug", () => void n++);
    const r = await o.get(`/api/drives/${drive._id}/applications`);
    mongoose.set("debug", false);
    expect(r.status).toBe(200);
    expect(r.body.applications).toHaveLength(count);
    return n;
  }
  it("issues a bounded number of queries however many students applied", async () => {
    const few = await queriesFor(3);
    const many = await queriesFor(20);
    expect(many - few).toBeLessThanOrEqual(2);
  });
});
