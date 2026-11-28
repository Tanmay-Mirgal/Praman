import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import PDFDocument from "pdfkit";
import { createApp } from "../app";
import { Tenant } from "../db/models";
import { setChatFn } from "../ai/nvidia";
import { config } from "../config";
import { seedDatabase } from "../seed/seed";
import { extractPdfText } from "../modules/profile/pdfText";
import { newStudent } from "./helpers";
import { startTestDb, stopTestDb } from "./testDb";

const app = createApp();
let tenantA: string;

beforeAll(async () => {
  await startTestDb();
  await seedDatabase({ reset: true });
  tenantA = String((await Tenant.findOne({ name: "Demo College A" }))!._id);
});
afterAll(stopTestDb);
afterEach(() => {
  setChatFn(null);
  config.aiCacheOnly = true;
});

/** A resume laid out like a real one: headings, wrapped bullets, right-aligned dates, a tech line. */
function resumePdf(name = "Riya Kapoor"): Promise<Buffer> {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ margin: 50 });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    const heading = (t: string) => doc.moveDown(0.6).font("Helvetica-Bold").fontSize(12).text(t.toUpperCase()).font("Helvetica").fontSize(10);
    const row = (left: string, right: string) => {
      const y = doc.y;
      doc.font("Helvetica-Bold").text(left, 50, y, { width: 380 });
      doc.font("Helvetica").text(right, 430, y, { width: 130, align: "right" });
    };
    doc.font("Helvetica-Bold").fontSize(18).text(name).font("Helvetica").fontSize(10).text("riya@example.com | Pune");
    heading("Technical Skills");
    doc.text("Languages: JavaScript, TypeScript, Python");
    doc.text("Frameworks: React, Node.js, Express.js");
    heading("Experience");
    row("Backend Intern, Acme Payments", "2024 - 2025");
    doc.text("Node.js, Express.js, MongoDB, Redis", 50);
    doc.text("- Built a payment reconciliation service in Node.js that matches settlement files against ledger entries and flags mismatches for review.", 50, undefined, { width: 440 });
    heading("Projects");
    row("Campus Connect", "github.com/riya/campus");
    doc.text("React, Node.js, MongoDB", 50);
    doc.text("- Built a placement notice board where students follow companies and get alerts when a drive is announced, with role based access for officers.", 50, undefined, { width: 440 });
    row("Expense Splitter", "2023");
    doc.text("- Wrote a Python and SQLite app that splits group expenses and settles balances.", 50, undefined, { width: 440 });
    heading("Achievements");
    doc.text("- Finalist, Smart India Hackathon 2024", 50);
    doc.text("- AWS Certified Cloud Practitioner", 50);
    doc.end();
  });
}

describe("resume extraction", () => {
  it("reads a PDF into visual lines and keeps bullets, headings and dates on their own lines", async () => {
    const text = await extractPdfText(new Uint8Array(await resumePdf()));
    const lines = text.split("\n");
    expect(lines).toContain("TECHNICAL SKILLS");
    expect(lines.some((l) => /^Backend Intern, Acme Payments.*2024 - 2025$/.test(l))).toBe(true);
    // a wrapped bullet is two lines but still contains its words in order
    expect(text.replace(/\s+/g, " ")).toContain("matches settlement files against ledger entries");
  });

  it("builds clean suggestions from a real PDF without a model", async () => {
    const s = await newStudent(app, tenantA, "Riya K");
    await s.put("/api/me/profile/basics").send({ name: "Riya K", collegeEmail: "riya@college.edu", branch: "CSE", gradYear: 2026, targetRole: "Backend Developer" });
    const up = await s.post("/api/me/resume").set("Content-Type", "application/pdf").send(await resumePdf());
    expect(up.body.resume.extraction).toBe("ok");
    const sug = (await s.get("/api/me/resume/suggestions")).body;
    expect(sug.source).toBe("rules");
    expect(sug.projects.map((p: { title: string }) => p.title)).toEqual(["Campus Connect", "Expense Splitter"]);
    expect(sug.projects[0].description).toContain("get alerts when a drive is announced");
    expect(sug.projects[0].skills).toEqual(expect.arrayContaining(["React", "MongoDB"]));
    const kinds = sug.achievements.map((a: { kind: string; title: string }) => `${a.kind}:${a.title}`);
    expect(kinds.filter((k: string) => k.startsWith("internship:"))).toHaveLength(1);
    expect(kinds.some((k: string) => /hackathon:.*Smart India/.test(k))).toBe(true);
    expect(kinds.some((k: string) => /certification:.*AWS/.test(k))).toBe(true);
    expect(sug.skills.map((x: { name: string }) => x.name)).toEqual(expect.arrayContaining(["JavaScript", "Python", "React"]));
  });

  it("uses the model when configured but drops anything not grounded in the resume text", async () => {
    config.aiCacheOnly = false;
    let calls = 0;
    setChatFn(async () => {
      calls++;
      return JSON.stringify({
        skills: ["Python", "Kubernetes", "React"],
        projects: [
          { title: "Campus Connect", description: "A notice board for placements.", technologies: ["React", "Kafka"], url: "" },
          { title: "Quantum Trading Bot", description: "Invented by the model.", technologies: ["Rust"], url: "" },
        ],
        achievements: [
          { kind: "hackathon", title: "Finalist, Smart India Hackathon 2024", description: "" },
          { kind: "award", title: "Nobel Prize in Physics", description: "" },
        ],
      });
    });
    const s = await newStudent(app, tenantA, "Model Mira");
    await s.put("/api/me/profile/basics").send({ name: "Mira", collegeEmail: "mira@college.edu", branch: "CSE", gradYear: 2026, targetRole: "Backend Developer" });
    await s.post("/api/me/resume").set("Content-Type", "application/pdf").send(await resumePdf());
    const a = (await s.get("/api/me/resume/suggestions")).body;
    const b = (await s.get("/api/me/resume/suggestions")).body;
    expect(a.source).toBe("ai");
    expect(a.projects.map((p: { title: string }) => p.title)).toEqual(["Campus Connect"]);
    expect(a.projects[0].skills).toContain("React");
    expect(a.projects[0].skills).not.toContain("Kafka");
    expect(a.achievements.map((x: { title: string }) => x.title)).toEqual(["Finalist, Smart India Hackathon 2024"]);
    expect(a.skills.map((x: { name: string }) => x.name)).not.toContain("Kubernetes");
    expect(b.projects).toHaveLength(1);
    expect(calls).toBeLessThanOrEqual(1); // upload warm-up + both reads share one model call
  });

  it("falls back to the offline reader when the model fails", async () => {
    config.aiCacheOnly = false;
    setChatFn(async () => {
      throw new Error("model down");
    });
    const s = await newStudent(app, tenantA, "Fallback Fin");
    await s.put("/api/me/profile/basics").send({ name: "Fin", collegeEmail: "fin@college.edu", branch: "CSE", gradYear: 2026, targetRole: "Backend Developer" });
    // a different resume text, so the earlier cached model answer does not apply
    await s.post("/api/me/resume").set("Content-Type", "application/pdf").send(await resumePdf("Fin Fallback"));
    const sug = (await s.get("/api/me/resume/suggestions")).body;
    expect(sug.available).toBe(true);
    expect(sug.source).toBe("rules");
    expect(sug.projects.length).toBeGreaterThan(0);
  });
});
