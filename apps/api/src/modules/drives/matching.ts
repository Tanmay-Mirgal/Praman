import { Types } from "mongoose";
import { driveTab, evaluateAcademics, matchDrive, type MatchInput, type MatchResult, type SkillTier } from "@praman/shared";
import { Drive, User } from "../../db/models";
import { ensureProfile, loadSkillViews, type SkillView } from "../profile/service";

type DriveDoc = InstanceType<typeof Drive>;

/** What a student brings to a match: confirmed academics and the tier of each skill on the profile. Loaded once per request. */
export interface StudentContext {
  userId: Types.ObjectId;
  academics: { cgpa?: number | null; backlogs?: number | null; selfCgpa?: number | null; selfBacklogs?: number | null; branch?: string | null };
  views: SkillView[];
  held: Array<{ name: string; tier: SkillTier }>;
}

export async function loadStudentContext(userId: string | Types.ObjectId): Promise<StudentContext> {
  const uid = new Types.ObjectId(String(userId));
  const [user, profile] = await Promise.all([User.findById(uid).lean(), ensureProfile(uid)]);
  const views = await loadSkillViews(uid, profile);
  return {
    userId: uid,
    academics: { cgpa: user?.cgpa, backlogs: user?.backlogs, selfCgpa: user?.selfCgpa, selfBacklogs: user?.selfBacklogs, branch: user?.branch },
    views,
    held: views.map((v) => ({ name: v.name, tier: v.tier })),
  };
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
