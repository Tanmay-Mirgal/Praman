import { Types } from "mongoose";
import { driveTab, evaluateAcademics, matchDrive, type MatchInput, type MatchResult, type SkillTier } from "@praman/shared";
import { Drive, Profile, User } from "../../db/models";
import { assessmentsForMany, ensureProfile, skillViews, tierInputsForMany, type SkillView } from "../profile/service";

type DriveDoc = InstanceType<typeof Drive>;

/** What a student brings to a match: confirmed academics and the tier of each skill on the profile. Loaded once per request. */
export interface StudentContext {
  userId: Types.ObjectId;
  academics: { cgpa?: number | null; backlogs?: number | null; selfCgpa?: number | null; selfBacklogs?: number | null; branch?: string | null };
  views: SkillView[];
  held: Array<{ name: string; tier: SkillTier }>;
}

/** Contexts for many students with a fixed number of queries (not a handful per student). */
export async function loadStudentContexts(userIds: Array<string | Types.ObjectId>, opts: { createMissing?: boolean } = {}): Promise<Map<string, StudentContext>> {
  const ids = [...new Set(userIds.map(String))].map((u) => new Types.ObjectId(u));
  const [users, profiles] = await Promise.all([User.find({ _id: { $in: ids } }).lean(), Profile.find({ userId: { $in: ids } })]);
  const profileOf = new Map(profiles.map((p) => [String(p.userId), p]));
  // A student who never opened their profile: created on first use, or (for read-only views) treated as an empty profile without writing one.
  for (const id of ids) if (!profileOf.has(String(id))) profileOf.set(String(id), opts.createMissing === false ? new Profile({ userId: id }) : await ensureProfile(id));
  const assessments = await assessmentsForMany(ids);
  const tierInputs = await tierInputsForMany(ids.map((id) => ({ userId: id, profile: profileOf.get(String(id))!, assessments: assessments.get(String(id)) ?? [] })));
  const userOf = new Map(users.map((u) => [String(u._id), u]));
  return new Map(
    ids.map((uid) => {
      const user = userOf.get(String(uid));
      const views = skillViews(profileOf.get(String(uid))!, assessments.get(String(uid)) ?? [], tierInputs.get(String(uid)));
      return [String(uid), { userId: uid, academics: { cgpa: user?.cgpa, backlogs: user?.backlogs, selfCgpa: user?.selfCgpa, selfBacklogs: user?.selfBacklogs, branch: user?.branch }, views, held: views.map((v) => ({ name: v.name, tier: v.tier })) }];
    }),
  );
}

export async function loadStudentContext(userId: string | Types.ObjectId): Promise<StudentContext> {
  return (await loadStudentContexts([userId])).get(String(userId))!;
}

/** The matcher's input for one drive. Must-have skills are the drive's required skills, good-to-have its preferred skills. */
export function matchInputFrom(ctx: StudentContext, drive: DriveDoc): MatchInput {
  const academics = evaluateAcademics({ minCgpa: drive.minCgpa, maxBacklogs: drive.maxBacklogs, allowedBranches: drive.allowedBranches ?? [] }, ctx.academics);
  return { mustHave: drive.requiredSkills, goodToHave: drive.preferredSkills, held: ctx.held, academics: academics.status };
}

export interface DriveMatch {
  match: MatchResult;
  tab: ReturnType<typeof driveTab>["tab"];
  qualifier: string[] | null;
}

export function matchFor(ctx: StudentContext, drive: DriveDoc): DriveMatch {
  const input = matchInputFrom(ctx, drive);
  return { match: matchDrive(input), ...driveTab(input) };
}
