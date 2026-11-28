import { describe, expect, it } from "vitest";
import { extractFromResume } from "./resume";

const RESUME = `Aarav Mehta
aarav@example.com | github.com/aaravm | Mumbai

EDUCATION
B.Tech Computer Science, Mumbai University 2022 - 2026
CGPA: 8.4

TECHNICAL SKILLS
Languages: JavaScript, TypeScript, Python, C++
Frameworks: React.js, Next.js, Node.js, Express.js
Databases: MongoDB, PostgreSQL, Redis
Tools: Git, Docker, Jira

EXPERIENCE
Software Engineer Intern □ Tata Advanced Systems Ltd. (TASL) Mumbai | 2024 □ 2025
Node.js · Express.js · MongoDB · React.js · WebSockets · Jest
• Engineered CTS□71, a confidential naval simulation platform replicating real-world Combat Management
Systems using the MERN stack (MongoDB, Express.js, React.js, Node.js).
• Implemented WebSocket-based, low-latency two-way communication between server and multiple clients,
keeping every operator console synchronized in real time.
• Authored automated Jest unit-test suites for mission-critical modules; delivered all modules in Agile sprints.

PROJECTS
Swasthya □ AI-powered home rehabilitation platform | Live
Next.js · TypeScript · MediaPipe · MongoDB · Clerk · WebSockets
• Built a full-stack AI-assisted home rehabilitation platform that turns a phone camera into a real-time
physiotherapy coach, with on-device pose tracking of 33 body landmarks (MediaPipe).
• Designed a deterministic movement engine with per-exercise templates and a rep-counting state
machine covering 7 exercises.
• Secured the platform with Clerk JWT authentication and server-side role-based authorization □RBAC□.
BuildPulse | Full-stack CI dashboard
• Developed a build dashboard that streams real-time build logs to users.
• Designed the data layer with PostgreSQL and Redis, implemented authentication with Better Auth, and deployed on AWS EC2.
FitTrack
• Habit tracking with daily cron reminders and weekly reports using Node.js and MongoDB.

ACHIEVEMENTS
• Co-authored 1 peer-reviewed research paper on AI-driven capabilities in Naval Combat Management Training
• Winner, Smart India Hackathon 2024 (internal round)
• AWS Certified Cloud Practitioner
• Solved 450+ problems on LeetCode
`;

describe("extractFromResume", () => {
  const r = extractFromResume(RESUME);

  it("finds real projects with clean titles, not wrapped sentence fragments", () => {
    const titles = r.projects.map((p) => p.title);
    expect(titles).toEqual(["Swasthya", "BuildPulse", "FitTrack"]);
    for (const t of titles) expect(/^[A-Z]/.test(t) && t.length < 60).toBe(true);
  });

  it("keeps each project's full description and technologies", () => {
    const sw = r.projects[0];
    expect(sw.description).toContain("on-device pose tracking of 33 body landmarks (MediaPipe)");
    expect(sw.description).toContain("rep-counting state machine covering 7 exercises");
    expect(sw.description).toContain("(RBAC)");
    expect(sw.skills).toEqual(expect.arrayContaining(["Next.js", "TypeScript", "MongoDB"]));
    expect(r.projects[1].skills).toEqual(expect.arrayContaining(["PostgreSQL", "Redis"]));
  });

  it("makes one internship entry with its bullets, not one entry per line", () => {
    const intern = r.achievements.filter((a) => a.kind === "internship");
    expect(intern).toHaveLength(1);
    expect(intern[0].title).toMatch(/Software Engineer Intern/);
    expect(intern[0].title).toMatch(/Tata Advanced Systems/);
    expect(intern[0].title).not.toMatch(/[□)]\s*2025$/);
    expect(intern[0].description).toContain("WebSocket-based");
    expect(intern[0].description).toContain("Jest unit-test suites");
    expect(intern[0].skills).toEqual(expect.arrayContaining(["Node.js", "MongoDB"]));
  });

  it("lists achievements as separate, correctly typed entries", () => {
    const by = (re: RegExp) => r.achievements.find((a) => re.test(a.title));
    expect(by(/peer-reviewed/)?.kind).toBe("research");
    expect(by(/Smart India Hackathon/)?.kind).toBe("hackathon");
    expect(by(/AWS Certified/)?.kind).toBe("certification");
    expect(by(/LeetCode/)).toBeTruthy();
    // no technology list or bullet fragment became an achievement
    expect(r.achievements.some((a) => /^Node\.js ·/.test(a.title))).toBe(false);
  });

  it("reads skills from the skills section and does not take them from education", () => {
    const names = r.skills.map((s) => s.name);
    expect(names).toEqual(expect.arrayContaining(["JavaScript", "TypeScript", "Python", "React", "MongoDB", "PostgreSQL", "Docker"]));
    expect(names.some((n) => /cgpa|mumbai|b\.tech/i.test(n))).toBe(false);
  });

  it("restores punctuation lost to missing glyphs", () => {
    const all = JSON.stringify(r);
    expect(all).not.toContain("□");
    expect(r.achievements[0].title).toMatch(/2024\s[–-]\s2025/);
  });

  it("handles resumes without bullet markers and with wrapped lines", () => {
    const plain = `PROJECTS
Campus Connect
Built a placement notice board where students can follow companies and receive updates when a drive is
announced, using React and Firebase.
Expense Splitter
A small app to split group expenses, written in Python with Flask and SQLite.

SKILLS
Python, Flask, React, Firebase`;
    const p = extractFromResume(plain);
    expect(p.projects.map((x) => x.title)).toEqual(["Campus Connect", "Expense Splitter"]);
    expect(p.projects[0].description).toContain("when a drive is announced");
  });

  it("returns nothing invented for an empty or heading-only resume", () => {
    expect(extractFromResume("")).toEqual({ skills: [], projects: [], achievements: [] });
    const only = extractFromResume("PROJECTS\nACHIEVEMENTS\nSKILLS");
    expect(only.projects).toHaveLength(0);
    expect(only.achievements).toHaveLength(0);
  });
});
