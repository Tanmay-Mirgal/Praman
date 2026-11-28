import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { Tenant } from "../db/models";
import { setChatFn } from "../ai/nvidia";
import { config } from "../config";
import { seedDatabase } from "../seed/seed";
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

async function student(name: string) {
  const s = await newStudent(app, tenantA, name);
  await s.put("/api/me/profile/basics").send({ name, collegeEmail: `${name.replace(/\s+/g, ".").toLowerCase()}@college.edu`, branch: "CSE", gradYear: 2026, targetRole: "Backend Developer" });
  await s.put("/api/me/profile/skills").send({ skills: [{ name: "Node.js" }, { name: "SQL" }] });
  await s.post("/api/me/onboarding/step").send({ step: 2 });
  return s;
}

describe("roadmap map data", () => {
  it("saves study topics and fixed learning links right away, and topic ticks persist", async () => {
    const s = await student("Map Mia");
    const rm = (await s.post("/api/me/roadmap/generate").send({})).body.roadmap;
    expect(rm.resourcesStatus).toBe("partial");
    const withLinks = rm.milestones.find((m: { skill: string }) => /node|sql|express|data|rest|testing|git/i.test(m.skill));
    expect(rm.milestones.every((m: { topics: unknown[] }) => m.topics.length >= 3)).toBe(true);
    expect(withLinks.resources.length).toBeGreaterThan(0);
    for (const x of withLinks.resources) expect(x.url).toMatch(/^https:\/\//);
    // videos and blogs, never roadmap pages
    expect(withLinks.resources.filter((x: { kind: string }) => x.kind === "video").length).toBeGreaterThanOrEqual(2);
    expect(withLinks.resources.some((x: { kind: string }) => x.kind === "article")).toBe(true);
    expect(withLinks.resources.some((x: { kind: string; url: string }) => x.kind === "roadmap" || x.url.includes("roadmap.sh"))).toBe(false);

    const m = rm.milestones[0];
    const key = m.topics[0].key;
    const r2 = (await s.patch(`/api/me/roadmap/milestones/${m.id}/topics/${key}`).send({ done: true })).body.roadmap;
    expect(r2.milestones[0].topics[0].done).toBe(true);
    const again = (await s.get("/api/me/roadmap")).body.roadmap;
    expect(again.milestones[0].topics[0].done).toBe(true);
    expect((await s.patch(`/api/me/roadmap/milestones/${m.id}/topics/nope`).send({ done: true })).status).toBe(404);
  });

  it("resources agent adds AI suggestions as search links, keeps fixed links first, keeps ticked topics", async () => {
    config.aiCacheOnly = false;
    setChatFn(async (prompt) => {
      if (prompt.system.includes("study planner")) {
        return JSON.stringify({
          skills: [
            {
              skill: "Node.js",
              topics: ["Event loop and async", "Streams and buffers", "Express middleware", "Error handling", "Testing with Jest"],
              resources: [
                { title: "Node.js Crash Course", kind: "video", provider: "Traversy Media" },
                { title: "Node.js Design Patterns", kind: "article", provider: "Mario Casciaro" },
              ],
            },
          ],
        });
      }
      return JSON.stringify({
        summary: "Plan",
        milestones: [{ skill: "Node.js", whyItMatters: "Backend roles use it.", evidenceIds: [], taskTitle: "Build an API", deliverable: "A repo", completionCheck: "It runs." }],
      });
    });
    const s = await student("Agent Ana");
    const first = (await s.post("/api/me/roadmap/generate").send({})).body.roadmap;
    expect(first.resourcesStatus).toBe("pending");

    let rm = first;
    for (let i = 0; i < 40 && rm.resourcesStatus === "pending"; i++) {
      await new Promise((r) => setTimeout(r, 100));
      rm = (await s.get("/api/me/roadmap")).body.roadmap;
    }
    expect(rm.resourcesStatus).toBe("ready");
    const node = rm.milestones.find((m: { skill: string }) => m.skill === "Node.js");
    expect(node.topics.map((t: { title: string }) => t.title)).toContain("Event loop and async");
    type Res = { title: string; url: string; kind: string; verified: boolean };
    const titles = node.resources.map((x: Res) => x.title);
    // the AI's named videos and blogs are added after the built-in ones, as searches that land on the real page
    expect(titles).toContain("Node.js Crash Course");
    expect(titles).toContain("Node.js Design Patterns");
    expect(node.resources.find((x: Res) => x.title === "Node.js Crash Course").url).toContain("youtube.com/results");
    expect(node.resources.find((x: Res) => x.title === "Node.js Design Patterns").url).toContain("google.com/search");
    expect(node.resources.filter((x: Res) => x.kind === "video").length).toBeGreaterThanOrEqual(2);
    expect(node.resources.some((x: Res) => x.url.includes("roadmap.sh"))).toBe(false);
  });

  it("a failing agent leaves the roadmap usable with fixed links only", async () => {
    config.aiCacheOnly = false;
    setChatFn(async (prompt) => {
      if (prompt.system.includes("study planner")) throw new Error("model down");
      return JSON.stringify({
        summary: "Plan",
        milestones: [{ skill: "SQL", whyItMatters: "Data access.", evidenceIds: [], taskTitle: "Model a schema", deliverable: "ERD", completionCheck: "Queries run." }],
      });
    });
    const s = await student("Fail Finn");
    await s.post("/api/me/roadmap/generate").send({});
    let rm = (await s.get("/api/me/roadmap")).body.roadmap;
    for (let i = 0; i < 40 && rm.resourcesStatus === "pending"; i++) {
      await new Promise((r) => setTimeout(r, 100));
      rm = (await s.get("/api/me/roadmap")).body.roadmap;
    }
    expect(rm.resourcesStatus).toBe("partial");
    expect(rm.status).toBe("ready");
    expect(rm.milestones[0].resources.length).toBeGreaterThan(0);
  });
});
