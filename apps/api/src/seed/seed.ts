import bcrypt from "bcryptjs";
import mongoose, { Types } from "mongoose";
import { pathToFileURL } from "node:url";
import type { UserRole } from "@praman/shared";
import { connectDb } from "../db/connect";
import { runWithTenant } from "../db/context";
import {
  Attestation,
  Drive,
  Evidence,
  Jd,
  RuleSet,
  Skill,
  StudentSkill,
  Tenant,
  TargetRole,
  User,
} from "../db/models";
import { append } from "../modules/audit/audit";
import { SAMPLE_JDS, SKILL_CATALOG, TARGET_ROLES } from "./catalog";
import { seedExtras } from "./extras";

export interface SeedOptions {
  studentsPerTenant?: number;
  reset?: boolean;
  log?: (msg: string) => void;
}

export interface StaffCredential {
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
const BRANCHES = ["CSE", "IT", "ECE", "MECH", "CIVIL"];
const GENDERS = ["female", "male", "nonbinary"];

// Small deterministic PRNG so seeds are reproducible.
function prng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export async function seedDatabase(opts: SeedOptions = {}) {
  const log = opts.log ?? (() => undefined);
  const studentsPerTenant = opts.studentsPerTenant ?? 40;

  if (opts.reset) {
    await mongoose.connection.dropDatabase();
    await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
    log("Database dropped.");
  }

  const credentials: StaffCredential[] = [];
  if (await Tenant.findOne({ name: TENANTS[0].name })) {
    log("Already seeded (use --reset to reseed).");
    for (const t of TENANTS) {
      for (const role of ["officer", "mentor", "recruiter"] as const) {
        credentials.push({
          tenant: t.name,
          role,
          email: `${role}.${t.suffix}@demo.test`,
          password: PASSWORD,
        });
      }
    }
    await seedExtras(log);
    return { credentials, seeded: false };
  }

  // Global (non-tenant) collections.
  const skills = await Skill.insertMany(
    SKILL_CATALOG.map((s) => ({ label: s.label, category: s.category, aliases: s.aliases ?? [] })),
  );
  const skillByLabel = new Map(skills.map((s) => [s.label, s._id]));
  await TargetRole.insertMany(
    TARGET_ROLES.map((r) => ({
      title: r.title,
      requiredSkillIds: r.skills.map((l) => skillByLabel.get(l)).filter(Boolean),
    })),
  );

  const passwordHash = await bcrypt.hash(PASSWORD, 8);

  for (const [tIdx, t] of TENANTS.entries()) {
    const tenant = await Tenant.create({ name: t.name });
    const tenantId = String(tenant._id);
    const rand = prng(1000 + tIdx);
    const pick = <T>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];

    await runWithTenant(tenantId, async () => {
      const staff: Record<string, Types.ObjectId> = {};
      for (const role of ["officer", "mentor", "recruiter"] as const) {
        const email = `${role}.${t.suffix}@demo.test`;
        const u = await User.create({
          role,
          name: `${role[0].toUpperCase()}${role.slice(1)} ${t.suffix.toUpperCase()}`,
          email,
          passwordHash,
        });
        staff[role] = u._id;
        credentials.push({ tenant: t.name, role, email, password: PASSWORD });
      }

      // Rule set v1: CGPA >= 7, no backlogs, at least 1 verified of Java/SQL.
      const ruleSet = await RuleSet.create({
        version: 1,
        isActive: true,
        publishedBy: staff.officer,
        definition: {
          rules: [
            { id: "r1", type: "min_cgpa", value: 7.0, label: "CGPA >= 7.0" },
            { id: "r2", type: "max_backlogs", value: 0, label: "No active backlogs" },
            {
              id: "r3",
              type: "required_verified_skills",
              skills: [String(skillByLabel.get("Java")), String(skillByLabel.get("SQL"))],
              minCount: 1,
              label: "At least 1 of: Java, SQL verified",
            },
          ],
        },
      });

      const day = 24 * 3600 * 1000;
      await Drive.create([
        {
          company: `Acme Corp (${t.suffix.toUpperCase()})`,
          roleTitle: "Software Engineer",
          date: new Date(Date.now() + 14 * day),
          ruleSetId: ruleSet._id,
        },
        {
          company: `Globex (${t.suffix.toUpperCase()})`,
          roleTitle: "Data Analyst",
          date: new Date(Date.now() + 28 * day),
          ruleSetId: ruleSet._id,
        },
      ]);

      for (const jd of SAMPLE_JDS) {
        await Jd.create({
          title: jd.title,
          text: jd.text,
          status: "approved",
          extractedSkills: jd.skills.map((l) => skillByLabel.get(l)).filter(Boolean),
        });
      }

      // Synthetic students with varied attributes and skill states.
      for (let i = 0; i < studentsPerTenant; i++) {
        const stu = await User.create({
          role: "student",
          name: `Student ${t.suffix.toUpperCase()}${i + 1}`,
          cgpa: Math.round((5.5 + rand() * 4.4) * 10) / 10,
          backlogs: rand() < 0.75 ? 0 : 1 + Math.floor(rand() * 3),
          branch: pick(BRANCHES),
          gender: pick(GENDERS),
          isSynthetic: true,
        });
        const count = 2 + Math.floor(rand() * 5);
        const chosen = new Set<Types.ObjectId>();
        while (chosen.size < count) chosen.add(pick(skills)._id);
        for (const skillId of chosen) {
          const r = rand();
          const state = r < 0.22 ? "claimed" : r < 0.36 ? "observed" : r < 0.62 ? "evidence_linked" : r < 0.9 ? "verified" : "expired";
          const verifiedAt =
            state === "verified"
              ? new Date(Date.now() - Math.floor(rand() * 200) * day)
              : state === "expired"
                ? new Date(Date.now() - 400 * day)
                : undefined;
          const viaAttestation = state === "verified" && rand() < 0.5;
          const ss = await StudentSkill.create({
            userId: stu._id,
            skillId,
            state,
            verifiedAt,
            expiresAt: verifiedAt ? new Date(verifiedAt.getTime() + 365 * day) : undefined,
            source:
              state === "claimed" ? "manual" : viaAttestation || state === "expired" ? "attestation" : "github",
          });
          // Hard rule 1: anything beyond "claimed" has evidence or an attestation.
          if (state !== "claimed" && state !== "observed") {
            if (ss.source === "attestation") {
              await Attestation.create({
                studentSkillId: ss._id,
                mentorId: staff.mentor,
                note: "Synthetic attestation for demo data.",
              });
            } else {
              await Evidence.create({
                studentSkillId: ss._id,
                userId: stu._id,
                repoUrl: `https://github.com/synthetic-${t.suffix}/project-${i + 1}`,
                filePath: "src/index.ts",
                commitSha: Math.floor(rand() * 16 ** 8)
                  .toString(16)
                  .padStart(40, "0"),
                contentHash: "synthetic",
                authoredCommitCount: 1 + Math.floor(rand() * 20),
              });
            }
          }
        }
      }

      await append("system", "seed.completed", { students: studentsPerTenant });
    });
    log(`Seeded ${t.name}.`);
  }
  await seedExtras(log);
  return { credentials, seeded: true };
}

async function main() {
  const reset = process.argv.includes("--reset");
  await connectDb();
  const { credentials } = await seedDatabase({ reset, log: console.log });
  console.log("\nStaff credentials:");
  for (const c of credentials) console.log(`  ${c.tenant.padEnd(16)} ${c.role.padEnd(10)} ${c.email} / ${c.password}`);
  await mongoose.disconnect();
}

// Run only when executed directly (not when imported by tests).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}

