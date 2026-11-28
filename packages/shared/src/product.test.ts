import { describe, expect, it } from "vitest";
import { curatedResources, buildTemplateRoadmap, evaluateEligibility, extractFromResume, freeSlots, normSkill, proposeShortlist, skillStatus, type RoadmapContext } from "./index";

const none = { projects: [], achievements: [], assessments: [], confirmations: [] };

describe("skill status", () => {
  it("is self-declared until something supports it", () => {
    expect(skillStatus("React", none).status).toBe("self_declared");
  });
  it("links evidence from a project or achievement but never verifies on that alone", () => {
    const r = skillStatus("react", { ...none, projects: [{ title: "Todo", skills: ["React.js"] }] });
    expect(r.status).toBe("evidence_linked");
    expect(r.support[0].label).toContain("Todo");
    expect(skillStatus("SQL", { ...none, achievements: [{ title: "Hackathon", skills: ["sql"] }] }).status).toBe("evidence_linked");
  });
  it("verifies only through the rubric or an officer", () => {
    expect(skillStatus("SQL", { ...none, assessments: [{ topic: "SQL", correct: 4, total: 5, attemptNo: 1 }] }).status).toBe("verified");
    expect(skillStatus("SQL", { ...none, assessments: [{ topic: "SQL", correct: 2, total: 5, attemptNo: 1 }] }).status).toBe("evidence_linked");
    expect(skillStatus("SQL", { ...none, assessments: [{ topic: "SQL", correct: 2, total: 2, attemptNo: 1 }] }).status).toBe("evidence_linked"); // too few items
    expect(skillStatus("SQL", { ...none, confirmations: [{ skill: "sql" }] }).status).toBe("verified");
  });
});

describe("eligibility", () => {
  const criteria = { minCgpa: 7, maxBacklogs: 0, requiredSkills: ["Node.js", "SQL"], preferredSkills: ["Docker"] };
  const held = [{ name: "NodeJS", status: "self_declared" as const }, { name: "SQL", status: "verified" as const }];

  it("treats a missing confirmed record as needs confirmation, not a failure", () => {
    const r = evaluateEligibility(criteria, { selfCgpa: 9 }, held);
    expect(r.verdict).toBe("needs_confirmation");
    expect(r.reasons.find((x) => x.ruleId === "min_cgpa")?.message).toContain("you entered 9");
  });
  it("uses confirmed values and passes", () => {
    expect(evaluateEligibility(criteria, { cgpa: 7.5, backlogs: 0 }, held).verdict).toBe("eligible");
  });
  it("fails on a missing required skill, in plain language, and ignores missing preferred skills", () => {
    const r = evaluateEligibility(criteria, { cgpa: 8, backlogs: 0 }, [held[1]]);
    expect(r.verdict).toBe("not_eligible");
    expect(r.summary).toContain("Node.js");
    expect(r.preferred[0].matched).toBe(false);
    expect(evaluateEligibility({ ...criteria, requiredSkills: [] }, { cgpa: 8, backlogs: 0 }, []).verdict).toBe("eligible");
  });
  it("fails a confirmed CGPA below the bar", () => {
    expect(evaluateEligibility(criteria, { cgpa: 6.1, backlogs: 0 }, held).verdict).toBe("not_eligible");
  });
});

describe("shortlist and slots", () => {
  it("ranks by required then preferred matches and excludes ineligible applicants", () => {
    const c = { requiredSkills: ["SQL"], preferredSkills: ["Docker"] };
    const mk = (id: string, skills: string[], cg = 8) => ({ applicationId: id, name: id, appliedAt: new Date(), result: evaluateEligibility(c, { cgpa: cg, backlogs: 0 }, skills.map((name) => ({ name, status: "verified" as const }))) });
    const out = proposeShortlist([mk("a", ["SQL"]), mk("b", ["SQL", "Docker"]), mk("c", [])]);
    expect(out.proposed.map((p) => p.name)).toEqual(["b", "a"]);
    expect(out.excluded.map((e) => e.name)).toEqual(["c"]);
  });

  it("recommends videos and blogs first, never a roadmap, for any skill name", () => {
    const res = curatedResources("SQL querying on PostgreSQL");
    expect(res.filter((r) => r.kind === "video").length).toBeGreaterThanOrEqual(2);
    expect(res.some((r) => r.url.includes("youtube.com/results"))).toBe(true);
    expect(res.some((r) => r.kind === "article")).toBe(true);
    expect(res.some((r) => r.url.includes("sqlbolt.com"))).toBe(true); // one official doc is kept
    expect(res.some((r) => r.kind === "roadmap" || r.url.includes("roadmap.sh"))).toBe(false);
    const other = curatedResources("Pose data wrangling");
    expect(other.length).toBeGreaterThanOrEqual(4);
    expect(other.every((r) => r.verified === false)).toBe(true); // searches are never presented as fixed links
  });

  it("a passed skill test verifies the skill on its own, without any project", () => {
    const r = skillStatus("SQL", { ...none, assessments: [{ topic: "SQL", correct: 8, total: 10, attemptNo: 2, source: "skilltest" }] });
    expect(r.status).toBe("verified");
    expect(r.support[0].label).toContain("Skill test passed: 8/10 (80%)");
    // a mock assessment under the rubric still does not verify
    expect(skillStatus("SQL", { ...none, assessments: [{ topic: "SQL", correct: 3, total: 5, attemptNo: 1 }] }).status).toBe("evidence_linked");
  });

  it("shortlists strictly from verified skills and explains who was left out and why", () => {
    const c = { requiredSkills: ["SQL"], preferredSkills: [] };
    const mk = (id: string, status: "verified" | "evidence_linked" | "self_declared") => ({ applicationId: id, name: id, appliedAt: new Date(), result: evaluateEligibility(c, { cgpa: 8, backlogs: 0 }, [{ name: "SQL", status }]) });
    const out = proposeShortlist([mk("claimed", "self_declared"), mk("progress", "evidence_linked"), mk("proved", "verified")]);
    expect(out.proposed.map((p) => p.name)).toEqual(["proved"]);
    expect(out.excluded.find((x) => x.name === "claimed")?.reason).toContain("SQL (Unverified)");
    expect(out.excluded.find((x) => x.name === "progress")?.reason).toContain("SQL (In Progress)");
  });
  it("only returns slots that fit the window and avoid busy times", () => {
    const start = new Date("2030-01-01T09:00:00Z");
    const win = { start, end: new Date("2030-01-01T10:30:00Z") };
    const busy = [{ start, end: new Date("2030-01-01T09:30:00Z") }];
    const slots = freeSlots([win], 30, busy, 5);
    expect(slots.map((s) => s.start.toISOString())).toEqual(["2030-01-01T09:30:00.000Z", "2030-01-01T10:00:00.000Z"]);
  });
});

describe("resume extraction", () => {
  const text = ["Priya", "Skills", "Languages: JavaScript, Python", "Projects", "Expense Tracker", "- React and Express app with MongoDB", "Awards", "Smart India Hackathon finalist", "- Built a prototype"].join("\n");
  it("suggests skills, projects and achievements", () => {
    const s = extractFromResume(text);
    expect(s.skills.map((x) => x.name)).toEqual(expect.arrayContaining(["JavaScript", "Python", "React", "Express", "MongoDB"]));
    expect(s.projects[0]).toMatchObject({ title: "Expense Tracker" });
    expect(s.projects[0].skills).toEqual(expect.arrayContaining(["React"]));
    expect(s.achievements[0].kind).toBe("hackathon");
  });
  it("returns nothing for unreadable text", () => {
    expect(extractFromResume("")).toEqual({ skills: [], projects: [], achievements: [] });
  });
});

describe("roadmap template", () => {
  const base = (over: Partial<RoadmapContext>): RoadmapContext => ({ targetRole: "Backend Developer", skills: [], projects: [], achievements: [], mock: null, driveDemand: [], ...over });
  const skill = (name: string, status: "self_declared" | "evidence_linked" = "evidence_linked") => ({ name, category: "framework" as const, status, support: [] });

  it("never assigns a beginner task for a skill a project already shows, and anchors gaps on real projects", () => {
    const ms = buildTemplateRoadmap(base({ skills: [skill("Node.js"), skill("Express")], projects: [{ title: "Orders API", description: "", contribution: "", skills: ["Node.js", "Express"] }] }));
    expect(ms.find((m) => m.skill === "SQL")?.task.title).toContain("Orders API");
    expect(ms.find((m) => m.skill === "SQL")?.evidenceState).toBe("no_evidence_yet");
    expect(ms.some((m) => m.skill === "Node.js" && m.evidenceState !== "has_evidence")).toBe(false);
  });
  it("distinguishes no evidence from self-declared", () => {
    const ms = buildTemplateRoadmap(base({ skills: [skill("SQL", "self_declared")] }));
    expect(ms.find((m) => m.skill === "SQL")?.evidenceState).toBe("self_declared");
    expect(ms.find((m) => m.skill === "Node.js")?.evidenceState).toBe("no_evidence_yet");
  });
  it("adds the weakest mock topic and drive demand without inventing evidence ids", () => {
    const ms = buildTemplateRoadmap(base({ mock: { percent: 40, weakTopics: ["verbal"], attemptNo: 2 }, driveDemand: [{ skill: "Docker", drives: 3, total: 4 }] }), 12);
    expect(ms.some((m) => m.evidenceUsed.includes("mock:latest"))).toBe(true);
    expect(ms.find((m) => m.skill === "Docker")?.whyItMatters).toContain("3 of 4");
  });
  it("always returns at least one milestone", () => {
    expect(normSkill("NodeJS")).toBe("node.js");
    expect(buildTemplateRoadmap(base({ targetRole: "Data Analyst" })).length).toBeGreaterThan(0);
  });
});
