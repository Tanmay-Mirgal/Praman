import { Types } from "mongoose";
import { normSkill, sameSkill, weekOf, type CohortRow, type CohortSkillState } from "@praman/shared";
import { runWithTenant } from "../../db/context";
import { DemandSnapshot, Drive, Tenant, User } from "../../db/models";
import { unscoped } from "../../db/tenantPlugin";
import { loadStudentContexts } from "../drives/matching";

/** Published drives' demand for skills: the sample the numbers come from is always reported with them. */
export async function publishedDemand(): Promise<{ total: number; skills: Array<{ skill: string; drives: number; sample: string[] }> }> {
  const drives = await Drive.find({ status: "published" }).lean();
  const map = new Map<string, { skill: string; drives: number; sample: string[] }>();
  for (const d of drives) {
    const wanted = new Set([...d.requiredSkills, ...d.preferredSkills].map(normSkill));
    for (const w of wanted) {
      const label = [...d.requiredSkills, ...d.preferredSkills].find((s) => normSkill(s) === w) ?? w;
      const row = map.get(w) ?? { skill: label, drives: 0, sample: [] };
      row.drives++;
      if (row.sample.length < 5) row.sample.push(`${d.company} (${d.roleTitle})`);
      map.set(w, row);
    }
  }
  return { total: drives.length, skills: [...map.values()].sort((a, b) => b.drives - a.drives) };
}

/** Each current student's state for the given skills (verified only if the proof is still valid). One batch load, not one per student. */
export async function cohortRows(skills: string[]): Promise<CohortRow[]> {
  const students = await User.find({ role: "student", erasedAt: { $exists: false }, isPreviousBatch: { $ne: true } }).select("branch gradYear batchYear").lean();
  const ctxs = await loadStudentContexts(students.map((s) => s._id as Types.ObjectId), { createMissing: false });
  return students.map((s) => {
    const views = ctxs.get(String(s._id))?.views ?? [];
    const state: Record<string, CohortSkillState> = {};
    for (const skill of skills) {
      const v = views.find((x) => sameSkill(x.name, skill));
      state[skill] = !v ? "missing" : v.proof.state === "expired" ? "expired" : v.tier;
    }
    return { id: String(s._id), branch: s.branch ?? null, batch: s.batchYear ?? s.gradYear ?? null, skills: state };
  });
}

/** Saves this week's demand for the current college. Safe to run any number of times: the latest reading of the week wins. */
export async function recordDemandSnapshot(now: Date = new Date()): Promise<void> {
  const demand = await publishedDemand();
  await DemandSnapshot.updateOne({ week: weekOf(now) }, { $set: { total: demand.total, skills: demand.skills.map((s) => ({ skill: s.skill, drives: s.drives })), recordedAt: now } }, { upsert: true });
}

/** Background pass over every college (each in its own tenant context), so history builds even when no officer opens the page. */
export async function snapshotAllTenants(): Promise<void> {
  const tenants = await unscoped(Tenant.find().select("_id").lean());
  for (const t of tenants) {
    await runWithTenant(String(t._id), async () => await recordDemandSnapshot()).catch((e) => console.error("[demand-snapshot]", e instanceof Error ? e.message : e));
  }
}

let timer: NodeJS.Timeout | undefined;
export function startDemandSnapshots(intervalMs = 6 * 3_600_000): void {
  if (timer) return;
  void snapshotAllTenants();
  timer = setInterval(() => void snapshotAllTenants(), intervalMs);
  timer.unref();
}
