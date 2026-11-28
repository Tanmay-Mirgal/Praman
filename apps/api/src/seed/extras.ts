import { Types } from "mongoose";
import { Application, Company, Drive, Evidence, MockAttempt, MockQuestion, StudentSkill, TargetRole, Tenant, User } from "../db/models";
import { buildReport, computeConfidence, scoreAptitude, scoreMachine, selectQuestions } from "@praman/shared";
import { APTITUDE, MACHINE } from "./mockBank";
import { runWithTenant } from "../db/context";
import { append } from "../modules/audit/audit";

/**
 * Idempotent top-up data for v2 features. Safe to run on an already-seeded database
 * (it never touches real GitHub students and never needs `--reset`).
 */

const CATEGORIES = ["general", "general", "obc", "obc", "sc", "st"];
const DAY = 24 * 3600 * 1000;

function prng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export async function seedExtras(log: (m: string) => void = () => undefined): Promise<void> {
  const tenants = await Tenant.find().lean();
  const roles = await TargetRole.find().lean();

  for (const [i, t] of tenants.entries()) {
    await runWithTenant(String(t._id), async () => {
      const rand = prng(7000 + i);
      const pick = <T>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];

      // 1. Synthetic attributes for fairness / targets (only where missing; real students untouched)
      const synth = await User.find({ role: "student", isSynthetic: true, category: { $exists: false } });
      for (const u of synth) {
        u.category = pick(CATEGORIES);
        u.batchYear = 2026;
        u.targetRoleId = pick(roles)._id as Types.ObjectId;
        u.higherStudies = rand() < 0.06;
        await u.save();
      }
      if (synth.length) log(`${t.name}: added category/batch/target role to ${synth.length} synthetic students.`);

      // 1a. Evidence confidence for synthetic GitHub-sourced skills, and a few Observed skills
      const synthIds = await User.find({ role: "student", isSynthetic: true }).distinct("_id");
      const missing = await StudentSkill.find({
        userId: { $in: synthIds },
        source: "github",
        state: { $in: ["evidence_linked", "verified", "expired"] },
        confidence: { $exists: false },
      });
      for (const ss of missing) {
        const ev = await Evidence.findOne({ studentSkillId: ss._id }).lean();
        const authored = ev?.authoredCommitCount ?? 3;
        const burst = rand() < 0.12;
        const flags = burst ? [{ code: "burst", label: "Most commits within one day", detail: "Synthetic example of a burst pattern." }] : [];
        const c = computeConfidence({
          authoredCommits: authored,
          evidenceFiles: 1 + Math.floor(rand() * 5),
          repoCount: 1 + Math.floor(rand() * 2),
          lastCommitAt: new Date(Date.now() - Math.floor(rand() * 240) * DAY),
          hasTests: rand() < 0.45,
          hasCI: rand() < 0.3,
          flags: flags as never,
        });
        ss.confidence = c.score;
        ss.confidenceFactors = c.factors;
        ss.coherenceFlags = c.flags;
        await ss.save();
      }
      if (missing.length) log(`${t.name}: scored confidence for ${missing.length} synthetic skills.`);
      if ((await StudentSkill.countDocuments({ state: "observed" })) === 0) {
        const claimed = await StudentSkill.find({ userId: { $in: synthIds }, state: "claimed" }).limit(40);
        let n = 0;
        for (const ss of claimed) {
          if (rand() < 0.35) {
            ss.state = "observed";
            ss.source = "github";
            await ss.save();
            n++;
          }
        }
        if (n) log(`${t.name}: marked ${n} synthetic skills as observed.`);
      }

      // 1a-2. Companies for the simulated bulk mailer (.test addresses never resolve)
      if ((await Company.countDocuments()) === 0) {
        const names: Array<[string, string]> = [
          ["Northwind Systems", "Software"], ["Bluepeak Analytics", "Data"], ["Orbit Payments", "Fintech"], ["Kestrel Labs", "Robotics"],
          ["Lumen Health", "Healthtech"], ["Paperplane Cloud", "Cloud"], ["Granite Logistics", "Logistics"], ["Sable Security", "Security"],
          ["Tidal Commerce", "E-commerce"], ["Quartz Semiconductors", "Hardware"], ["Meridian Media", "Media"], ["Harbor Insurance Tech", "Insurtech"],
        ];
        await Company.insertMany(names.map(([name, sector]) => ({ name, sector, contactName: "Talent team", contactEmail: `hr@${name.toLowerCase().replace(/[^a-z]+/g, "")}.test` })));
        log(`${t.name}: seeded ${names.length} companies.`);
      }

      // 1b. Mock Drive question bank (per tenant)
      if ((await MockQuestion.countDocuments()) === 0) {
        await MockQuestion.insertMany([
          ...APTITUDE.map(([topic, text, options, answerIndex]) => ({ kind: "aptitude", topic, text, options, answerIndex, status: "approved" })),
          ...MACHINE.map((m) => ({ kind: "machine", topic: m.topic, text: m.text, fnName: m.fnName, starter: m.starter, tests: m.tests, points: 10, status: "approved" })),
        ]);
        log(`${t.name}: seeded ${APTITUDE.length + MACHINE.length} mock drive questions.`);
      }

      // 1c. Completed mock attempts for ~half the synthetic current batch (reports + predictions need them)
      if ((await MockAttempt.countDocuments()) === 0) {
        const bank = await MockQuestion.find().lean();
        const apt = bank.filter((q) => q.kind === "aptitude");
        const mach = bank.filter((q) => q.kind === "machine");
        const cohort = await User.find({ role: "student", isSynthetic: true, isPreviousBatch: { $ne: true } }).lean();
        const attempts = [];
        for (const s of cohort) {
          if (rand() > 0.55) continue;
          const skill = Math.min(0.95, Math.max(0.15, ((s.cgpa ?? 6.5) - 4) / 6 + (rand() - 0.5) * 0.3));
          const runs = rand() < 0.25 ? 2 : 1;
          for (let n = 1; n <= runs; n++) {
            const chosen = selectQuestions(apt, 30, String(s._id), n, "apt");
            const answers = chosen.map((q) => (rand() < skill + (n - 1) * 0.1 ? q.answerIndex ?? 0 : ((q.answerIndex ?? 0) + 1) % 4));
            const aptitude = scoreAptitude(chosen.map((q) => ({ id: String(q._id), topic: q.topic, answerIndex: q.answerIndex ?? 0 })), answers);
            const probs = selectQuestions(mach, 2, String(s._id), n, "mach");
            const machine = scoreMachine(
              probs.map((p) => ({ id: String(p._id), topic: p.topic, testCount: p.tests.length })),
              probs.map((p) => ({ problemId: String(p._id), passed: Math.round(p.tests.length * Math.min(1, skill + (n - 1) * 0.1 + (rand() - 0.5) * 0.4)) })),
            );
            const isk = Math.round(Math.min(5, Math.max(0, (skill + (n - 1) * 0.1) * 5 + (rand() - 0.5) * 2)) * 5);
            const report = buildReport({
              aptitude,
              machine,
              interview: { score: isk, total: 25, weakTopics: skill < 0.55 ? ["depth of answer"] : [], feedback: [] },
            });
            attempts.push({
              userId: s._id,
              roleTitle: "General",
              attemptNo: n,
              aptitudeIds: chosen.map((q) => q._id),
              machineIds: probs.map((p) => p._id),
              rounds: { aptitude, machine },
              report,
              status: "completed",
              completedAt: new Date(Date.now() - (runs - n + 1) * 7 * DAY),
            });
          }
        }
        if (attempts.length) await MockAttempt.insertMany(attempts);
        log(`${t.name}: created ${attempts.length} mock drive attempts.`);
      }

      // 1d. Previous-batch alumni with recorded outcomes: training data for the placement forecast
      if ((await User.countDocuments({ role: "student", isPreviousBatch: true })) === 0) {
        const branches = ["CSE", "IT", "ECE", "MECH", "CIVIL"];
        const alumni = [];
        for (let k = 0; k < 90; k++) {
          const ability = rand();
          const cgpa = Math.round((5 + ability * 4.5 + (rand() - 0.5)) * 10) / 10;
          const coverage = Math.min(1, Math.max(0, ability * 0.55 + (rand() - 0.5) * 0.25)); // alumni cover less of a role than the model's raw scale, like the current batch
          const mock = rand() < 0.35 ? undefined : Math.round(Math.min(100, Math.max(5, ability * 100 + (rand() - 0.5) * 30)));
          const confidence = rand() < 0.3 ? undefined : Math.min(1, Math.max(0.1, ability + (rand() - 0.5) * 0.3));
          const backlogs = ability < 0.2 ? 1 + Math.floor(rand() * 3) : rand() < 0.05 ? 1 : 0;
          const score = 0.5 * ability + 0.3 * coverage + 0.1 * (cgpa / 10) - 0.06 * backlogs + (rand() - 0.5) * 0.25;
          const placed = score > 0.4;
          alumni.push({
            role: "student",
            name: `Alumnus ${t.name.slice(-1)}${String(k + 1).padStart(3, "0")}`,
            cgpa,
            backlogs,
            branch: pick(branches),
            gender: pick(["female", "male", "nonbinary"]),
            category: pick(CATEGORIES),
            isSynthetic: true,
            isPreviousBatch: true,
            batchYear: 2025,
            higherStudies: !placed && rand() < 0.15,
            targetRoleId: pick(roles)._id,
            pastOutcome: { placed, ctc: placed ? Math.round((3.5 + score * 14 + rand() * 3) * 10) / 10 : undefined },
            pastFeatures: { coverage, mock, confidence },
          });
        }
        await User.insertMany(alumni);
        log(`${t.name}: seeded ${alumni.length} previous-batch outcomes.`);
      }

      // 2. Hiring pipeline for current-batch synthetic students
      if ((await Application.countDocuments()) > 0) return;
      const drives = await Drive.find().lean();
      const students = await User.find({ role: "student", isSynthetic: true, isPreviousBatch: { $ne: true } }).lean();
      const officer = await User.findOne({ role: "officer" }).lean();
      const docs = [];
      for (const d of drives) {
        for (const s of students) {
          if (rand() > 0.45) continue;
          const base = d.date.getTime() - 20 * DAY;
          const history: Array<{ stage: string; at: Date; by: string }> = [
            { stage: "applied", at: new Date(base), by: String(s._id) },
          ];
          let stage = "applied";
          const advance = (next: string, daysLater: number) => {
            stage = next;
            history.push({ stage: next, at: new Date(base + daysLater * DAY), by: String(officer?._id) });
          };
          const r = rand();
          if (r < 0.55) {
            advance("shortlisted", 1 + Math.floor(rand() * 4));
            if (rand() < 0.7) {
              advance("interviewed", 6 + Math.floor(rand() * 3));
              const outcome = rand();
              if (outcome < 0.5) advance("offered", 10 + Math.floor(rand() * 3));
              else if (outcome < 0.75) advance("rejected", 11);
            } else if (rand() < 0.4) advance("rejected", 5);
          } else if (r < 0.7) advance("rejected", 3);
          const offered = history.some((h) => h.stage === "offered");
          docs.push({
            userId: s._id,
            driveId: d._id,
            stage,
            stageHistory: history,
            feedback:
              history.some((h) => h.stage === "shortlisted") && rand() < 0.6
                ? [{ by: "seed", byName: "Recruiter", text: "Solid fundamentals.", at: new Date(base + 7 * DAY) }]
                : [],
            offer: offered ? { ctc: Math.round((4 + rand() * 14) * 10) / 10, status: "offered" } : undefined,
          });
        }
      }
      if (docs.length) await Application.insertMany(docs);
      await append("system", "seed.extras", { applications: docs.length });
      log(`${t.name}: created ${docs.length} applications.`);
    });
  }
}
