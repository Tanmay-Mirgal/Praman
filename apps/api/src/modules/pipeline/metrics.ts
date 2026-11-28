import { computeMetrics, type MetricsApplication, type MetricsStudent } from "@praman/shared";
import { Application, TargetRole, User } from "../../db/models";
import { CURRENT_STUDENTS, verifiedSkillIdsByUser } from "../decisions/service";

/** Unified PS metrics for the current batch (single source for dashboard + reports). */
export async function loadPlacementMetrics() {
  const [students, roles, apps, verified] = await Promise.all([
    User.find(CURRENT_STUDENTS).select("targetRoleId").lean(),
    TargetRole.find().lean(),
    Application.find().lean(),
    verifiedSkillIdsByUser(),
  ]);
  const required = new Map(roles.map((r) => [String(r._id), r.requiredSkillIds.map(String)]));
  const ids = new Set(students.map((s) => String(s._id)));

  const metricStudents: MetricsStudent[] = students.map((s) => ({
    id: String(s._id),
    verifiedSkillIds: verified.get(String(s._id)) ?? [],
    requiredSkillIds: s.targetRoleId ? (required.get(String(s.targetRoleId)) ?? null) : null,
  }));
  const metricApps: MetricsApplication[] = apps
    .filter((a) => ids.has(String(a.userId)))
    .map((a) => ({
      userId: String(a.userId),
      history: a.stageHistory.map((h) => ({ stage: h.stage as never, at: h.at as Date })),
      feedbackCount: a.feedback.length,
    }));
  return computeMetrics(metricStudents, metricApps);
}
