import { z } from "zod";
import { ACHIEVEMENT_KINDS, SKILL_CATEGORIES } from "./types";

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  tenantId: z.string().min(1),
});

export const apiErrorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});

const short = (n: number) => z.string().trim().max(n);

export const basicsSchema = z.object({
  name: z.string().trim().min(2).max(100),
  collegeEmail: z.string().trim().toLowerCase().email(),
  branch: z.string().trim().min(2).max(60),
  gradYear: z.coerce.number().int().min(2020).max(2040),
  targetRole: z.string().trim().min(2).max(80),
  cgpa: z.coerce.number().min(0).max(10).nullish(),
  backlogs: z.coerce.number().int().min(0).max(50).nullish(),
});

export const skillsSchema = z.object({
  skills: z
    .array(z.object({ name: z.string().trim().min(1).max(40), category: z.enum(SKILL_CATEGORIES).default("tool") }))
    .max(80),
});

export const projectInputSchema = z.object({
  id: z.string().optional(),
  title: z.string().trim().min(2).max(120),
  description: short(600).default(""),
  contribution: short(600).default(""),
  skills: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  link: short(300).optional().default(""),
});
export const projectsSchema = z.object({ projects: z.array(projectInputSchema).max(20) });

export const achievementInputSchema = z.object({
  id: z.string().optional(),
  kind: z.enum(ACHIEVEMENT_KINDS).default("other"),
  title: z.string().trim().min(2).max(160),
  organization: short(160).default(""),
  date: z.string().trim().max(10).optional().default(""),
  description: short(600).default(""),
  link: short(300).optional().default(""),
  skills: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
});
export const achievementsSchema = z.object({ achievements: z.array(achievementInputSchema).max(30) });

/** A meeting link is rendered as an href, so only https is accepted (never javascript: or data:). Empty clears it. */
export const meetingUrlSchema = z.union([z.literal(""), z.string().trim().max(300).url().refine((u) => /^https:\/\//i.test(u), "The meeting link must start with https://")]);

export const OFFER_STATUSES = ["offered", "accepted", "declined"] as const;
export const offerBodySchema = z.object({ ctcLpa: z.coerce.number().min(0).max(500), status: z.enum(OFFER_STATUSES).default("offered") });

export const driveInputSchema = z.object({
  company: z.string().trim().min(1).max(120),
  roleTitle: z.string().trim().min(1).max(120),
  jdText: z.string().trim().min(20).max(20000),
  deadline: z.coerce.date(),
  interviewMinutes: z.coerce.number().int().min(10).max(180).default(30),
  interviewer: z.string().trim().max(100).default(""),
  availability: z
    .array(z.object({ start: z.coerce.date(), end: z.coerce.date() }))
    .max(30)
    .default([]),
  requiredSkills: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  preferredSkills: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  minCgpa: z.coerce.number().min(0).max(10).nullish(),
  maxBacklogs: z.coerce.number().int().min(0).max(50).nullish(),
  ctcLpa: z.coerce.number().min(0).max(500).nullish(),
  allowedBranches: z.array(z.string().trim().min(1).max(60)).max(15).default([]),
  meetingUrl: meetingUrlSchema.optional(),
});
