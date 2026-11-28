import { Types } from "mongoose";
import { Application, Drive, TargetRole, Tenant, User } from "../db/models";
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
