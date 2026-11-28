import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { pathToFileURL } from "node:url";
import { SKILL_CATALOG, TARGET_ROLES, buildLedger, buildTemplateRoadmap, canonicalLabel, categoryOf, profileFingerprint, type UserRole } from "@praman/shared";
import { connectDb } from "../db/connect";
import { runWithTenant } from "../db/context";
import { Application, Drive, MockQuestion, Profile, Roadmap, Skill, TargetRole, Tenant, User } from "../db/models";
import { append } from "../modules/audit/audit";
import { buildRoadmapContext } from "../modules/roadmap/router";
import { APTITUDE, MACHINE } from "./mockBank";

/**
 * Idempotent: running it again only adds what is missing. It never drops data unless `--reset` is passed explicitly,
 * and it never touches real students (synthetic rows are flagged `isSynthetic`).
 */

export interface SeedOptions {
  studentsPerTenant?: number;
  reset?: boolean;
  log?: (msg: string) => void;
}

export interface Credential {
  tenant: string;
  role: UserRole;
  email: string;
  password: string;
}

const PASSWORD = "demo1234";
const TENANTS = [
  { name: "Demo College A", suffix: "a" },
  { name: "Demo College B", suffix: "b" },
];
const DAY = 24 * 3600 * 1000;

const SYNTH = [
  { name: "Aarav Mehta", branch: "CSE", role: "Backend Developer", skills: ["JavaScript", "Node.js", "Express", "Git"], project: { title: "Campus Notes API", skills: ["Node.js", "Express", "REST APIs"], contribution: "Built the REST endpoints and JWT auth" } },
  { name: "Diya Nair", branch: "IT", role: "Data Analyst", skills: ["Python", "Pandas", "SQL", "Excel"], project: { title: "Sales Dashboard", skills: ["Python", "Pandas", "Data Analysis"], contribution: "Cleaned the dataset and built the monthly report" } },
  { name: "Kabir Singh", branch: "CSE", role: "Full-Stack Developer", skills: ["JavaScript", "React", "Node.js", "MongoDB"], project: { title: "Hostel Mess App", skills: ["React", "MongoDB"], contribution: "Wrote the React front end and the order flow" } },
  { name: "Meera Iyer", branch: "ECE", role: "Backend Developer", skills: ["Java", "SQL", "Git"], project: { title: "Library System", skills: ["Java", "SQL"], contribution: "Designed the schema and the borrowing logic" } },
  { name: "Rohan Das", branch: "CSE", role: "Software Engineer", skills: ["C++", "Data Structures", "Git"], project: { title: "Maze Solver", skills: ["C++", "Data Structures"], contribution: "Implemented BFS and A* search" } },
  { name: "Sana Khan", branch: "IT", role: "Frontend Developer", skills: ["HTML", "CSS", "JavaScript"], project: { title: "Portfolio Site", skills: ["HTML", "CSS"], contribution: "Designed and coded the responsive layout" } },
];

export async function seedDatabase(opts: SeedOptions = {}) {
  const log = opts.log ?? (() => undefined);
  const perTenant = Math.min(opts.studentsPerTenant ?? SYNTH.length, SYNTH.length);

  if (opts.reset) {
    await mongoose.connection.dropDatabase();
    await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
    log("Database dropped (--reset).");
  }

  // Global catalogs.
  for (const s of SKILL_CATALOG) {
    await Skill.updateOne({ label: s.label }, { $setOnInsert: { label: s.label, category: s.category, aliases: s.aliases ?? [] } }, { upsert: true });
  }
  const skills = await Skill.find().lean();
  const idByLabel = new Map(skills.map((s) => [s.label, s._id]));
  for (const r of TARGET_ROLES) {
    await TargetRole.updateOne(
      { title: r.title },
      { $setOnInsert: { title: r.title, requiredSkillIds: r.skills.map((l) => idByLabel.get(l)).filter(Boolean) } },
      { upsert: true },
    );
  }

  const passwordHash = await bcrypt.hash(PASSWORD, 8);
  const credentials: Credential[] = [];

  for (const t of TENANTS) {
    const tenant = (await Tenant.findOne({ name: t.name })) ?? (await Tenant.create({ name: t.name }));
    const tenantId = String(tenant._id);
    await runWithTenant(tenantId, async () => {
      const mk = async (email: string, name: string, extra: Record<string, unknown>) => {
        const found = await User.findOne({ email });
        return found ?? User.create({ email, name, passwordHash, ...extra });
      };
      const officer = await mk(`officer.${t.suffix}@demo.test`, `Placement Officer ${t.suffix.toUpperCase()}`, { role: "officer" });
      credentials.push({ tenant: t.name, role: "officer", email: officer.email!, password: PASSWORD });
      // A brand-new student account for walking through onboarding.
      const fresh = await mk(`student.${t.suffix}@demo.test`, `New Student ${t.suffix.toUpperCase()}`, { role: "student", collegeEmail: `student.${t.suffix}@demo.test` });
      credentials.push({ tenant: t.name, role: "student", email: fresh.email!, password: PASSWORD });

      if ((await MockQuestion.countDocuments()) === 0) {
        await MockQuestion.insertMany([
          ...APTITUDE.map(([topic, text, options, answerIndex]) => ({ kind: "aptitude", topic, text, options, answerIndex, status: "approved" })),
          ...MACHINE.map((m) => ({ kind: "machine", topic: m.topic, text: m.text, fnName: m.fnName, starter: m.starter, tests: m.tests, points: 10, status: "approved" })),
        ]);
      }

      if ((await Drive.countDocuments()) === 0) {
        const L = t.suffix.toUpperCase();
        await Drive.create([
          { company: `Acme Corp (${L})`, roleTitle: "Backend Engineer", jdText: "Backend engineer with Node.js, Express and SQL. Docker is a plus.", deadline: new Date(Date.now() + 14 * DAY), status: "published", requiredSkills: ["Node.js", "Express", "SQL"], preferredSkills: ["Docker"], minCgpa: 7, maxBacklogs: 0, interviewMinutes: 30, interviewer: "Ms. Rao", availability: [{ start: new Date(Date.now() + 16 * DAY), end: new Date(Date.now() + 16 * DAY + 4 * 3600 * 1000) }], publishedAt: new Date(), suggestedBy: "officer" },
          { company: `Globex (${L})`, roleTitle: "Data Analyst", jdText: "Analyst with SQL, Python and Excel. Tableau preferred.", deadline: new Date(Date.now() + 21 * DAY), status: "published", requiredSkills: ["SQL", "Python"], preferredSkills: ["Excel", "Tableau"], minCgpa: 6.5, interviewMinutes: 30, interviewer: "Mr. Shah", availability: [{ start: new Date(Date.now() + 23 * DAY), end: new Date(Date.now() + 23 * DAY + 3 * 3600 * 1000) }], publishedAt: new Date(), suggestedBy: "officer" },
          { company: `Initech (${L})`, roleTitle: "Software Engineer", jdText: "Software engineer: Data Structures, Git and Testing. React is a plus.", deadline: new Date(Date.now() + 30 * DAY), status: "published", requiredSkills: ["Data Structures", "Git"], preferredSkills: ["Testing", "React"], interviewMinutes: 45, publishedAt: new Date(), suggestedBy: "officer" },
        ]);
      }

      // Synthetic classmates so the officer dashboard has something to show. They cannot sign in.
      let n = 0;
      for (const s of SYNTH.slice(0, perTenant)) {
        const email = `${s.name.toLowerCase().replace(/\s+/g, ".")}.${t.suffix}@synthetic.test`;
        if (await User.findOne({ email })) continue;
        n++;
        const u = await User.create({
          role: "student", name: s.name, email, collegeEmail: email, branch: s.branch, gradYear: 2026, targetRole: s.role,
          cgpa: 7 + (n % 3) * 0.6, backlogs: 0, academicConfirmedAt: new Date(), selfCgpa: 7 + (n % 3) * 0.6, selfBacklogs: 0,
          isSynthetic: true, onboardingDone: true,
        });
        await Profile.create({
          userId: u._id, stepsDone: [1, 2, 3, 4, 5, 6],
          skills: s.skills.map((x) => ({ name: canonicalLabel(x), category: categoryOf(x) })),
          projects: [{ title: s.project.title, description: "", contribution: s.project.contribution, skills: s.project.skills, origin: "manual" }],
        });
        const ctx = await buildRoadmapContext(String(u._id));
        const ms = buildTemplateRoadmap(ctx);
        const ledger = new Map(buildLedger(ctx).map((l) => [l.id, l.text]));
        await Roadmap.create({
          userId: u._id, status: "ready", targetRole: s.role, source: "template", model: "offline-template", fingerprint: profileFingerprint(ctx),
          summary: "Synthetic demo roadmap built from the offline template.", generatedAt: new Date(),
          milestones: ms.map((m, i) => ({ key: m.key, skill: m.skill, evidenceState: m.evidenceState, whyItMatters: m.whyItMatters, evidenceUsed: m.evidenceUsed.map((id) => ledger.get(id)).filter(Boolean), task: m.task, completionCheck: m.completionCheck, done: i === 0 && n % 2 === 0, doneAt: i === 0 && n % 2 === 0 ? new Date() : undefined })),
        });
        const first = await Drive.findOne({ roleTitle: "Software Engineer" });
        if (first && n <= 3) await Application.create({ userId: u._id, driveId: first._id, stage: "applied", stageHistory: [{ stage: "applied", at: new Date(), by: String(u._id) }], verdictAtApply: "eligible" });
      }
      await append("system", "seed.completed", { synthetic: n });
    });
    log(`Seeded ${t.name}.`);
  }
  return { credentials };
}

async function main() {
  const reset = process.argv.includes("--reset");
  await connectDb();
  const { credentials } = await seedDatabase({ reset, log: console.log });
  console.log("\nDemo credentials:");
  for (const c of credentials) console.log(`  ${c.tenant.padEnd(16)} ${c.role.padEnd(9)} ${c.email} / ${c.password}`);
  await mongoose.disconnect();
}

// Run only when executed directly (not when imported by tests).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}


