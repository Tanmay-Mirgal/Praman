import { Types } from "mongoose";
import {
  ACHIEVEMENT_KINDS,
  buildLedger,
  buildTemplateRoadmap,
  canonicalLabel,
  categoryOf,
  emailJobKey,
  evaluateEligibility,
  normSkill,
  profileFingerprint,
  proposeShortlist,
  weekOf,
  type Applicant,
} from "@praman/shared";
import { getTenantId } from "../db/context";
import {
  Appeal, Application, Assessment, DemandSnapshot, Decision, Drive, EmailBatch, EmailJob, Intervention, InterviewSlot,
  Profile, Roadmap, SignoffRequest, SkillTest, User,
} from "../db/models";
import { append } from "../modules/audit/audit";
import { removeAccounts, setCredential } from "../modules/auth/identity";
import { SHORTLIST_TEMPLATE } from "../modules/email/templates";
import { loadStudentContexts, matchFor, type StudentContext } from "../modules/drives/matching";
import { buildRoadmapContext } from "../modules/roadmap/router";

/**
 * Demo data for one college. Everything here is derived: students get evidence rows (tests, assessments, officer
 * confirmations), then eligibility, matches, shortlists and interviews are computed with the same functions the API uses.
 * Nothing is hardcoded on a dashboard. Deterministic (seeded PRNG), and it only ever touches rows flagged synthetic.
 */

const DAY = 24 * 3600 * 1000;
const HOUR = 3600 * 1000;
export const DEMO_MARK = "demo-seed";

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const bulk = async (model: unknown, docs: unknown[]) => {
  if (docs.length) await (model as { insertMany(d: unknown[]): Promise<unknown> }).insertMany(docs);
};

interface Arch {
  key: string;
  role: string;
  core: string[];
  extra: string[];
  projects: Array<{ title: string; skills: string[]; contribution: string }>;
}
const ARCHS: Arch[] = [
  {
    key: "backend", role: "Backend Developer", core: ["Node.js", "Express", "SQL"], extra: ["REST APIs", "MongoDB", "Git", "Docker", "Testing", "Java"],
    projects: [
      { title: "Campus Notes API", skills: ["Node.js", "Express", "REST APIs"], contribution: "Built the REST endpoints and JWT auth" },
      { title: "Inventory Service", skills: ["Node.js", "SQL", "Docker"], contribution: "Designed the schema and containerised the service" },
      { title: "Order Tracker", skills: ["Express", "MongoDB", "Testing"], contribution: "Wrote the order workflow and its test suite" },
    ],
  },
  {
    key: "frontend", role: "Frontend Developer", core: ["HTML", "CSS", "JavaScript"], extra: ["React", "TypeScript", "Git", "Tailwind CSS", "Testing"],
    projects: [
      { title: "Portfolio Site", skills: ["HTML", "CSS", "JavaScript"], contribution: "Designed and coded the responsive layout" },
      { title: "Weather Dashboard", skills: ["React", "JavaScript", "CSS"], contribution: "Built the component tree and API calls" },
      { title: "Quiz App", skills: ["React", "TypeScript", "Tailwind CSS"], contribution: "Implemented the quiz flow and scoring UI" },
    ],
  },
  {
    key: "fullstack", role: "Full-Stack Developer", core: ["JavaScript", "React", "Node.js"], extra: ["MongoDB", "SQL", "Git", "REST APIs", "TypeScript", "Docker"],
    projects: [
      { title: "Hostel Mess App", skills: ["React", "Node.js", "MongoDB"], contribution: "Wrote the React front end and the order flow" },
      { title: "Event Board", skills: ["React", "Node.js", "SQL"], contribution: "Built sign-ups, reminders and the admin view" },
      { title: "Chat Rooms", skills: ["JavaScript", "Node.js", "Docker"], contribution: "Implemented the realtime layer and deployment" },
    ],
  },
  {
    key: "data", role: "Data Analyst", core: ["Python", "SQL", "Pandas"], extra: ["Excel", "Tableau", "Data Analysis", "Machine Learning", "Git"],
    projects: [
      { title: "Sales Dashboard", skills: ["Python", "Pandas", "Data Analysis"], contribution: "Cleaned the dataset and built the monthly report" },
      { title: "Churn Predictor", skills: ["Python", "Machine Learning", "Pandas"], contribution: "Trained and evaluated the model" },
      { title: "Campus Survey Analysis", skills: ["SQL", "Excel", "Tableau"], contribution: "Modelled responses and built the dashboards" },
    ],
  },
  {
    key: "software", role: "Software Engineer", core: ["Data Structures", "Git", "OOP"], extra: ["C++", "Java", "Linux", "System Design", "Testing", "SQL"],
    projects: [
      { title: "Maze Solver", skills: ["C++", "Data Structures"], contribution: "Implemented BFS and A* search" },
      { title: "Library System", skills: ["Java", "OOP", "SQL"], contribution: "Designed the schema and the borrowing logic" },
      { title: "Mini Shell", skills: ["C++", "Linux", "Data Structures"], contribution: "Wrote the parser and process handling" },
    ],
  },
];

const FIRST = ["Aarav", "Vivaan", "Aditya", "Arjun", "Rohan", "Kabir", "Ishaan", "Reyansh", "Siddharth", "Karan", "Rahul", "Nikhil", "Varun", "Harsh", "Yash", "Pranav", "Tanmay", "Omkar", "Sahil", "Dhruv", "Aniket", "Mandar", "Saurabh", "Pratik", "Akash", "Diya", "Ananya", "Priya", "Neha", "Kavya", "Isha", "Meera", "Sneha", "Pooja", "Riya", "Shruti", "Tanvi", "Aishwarya", "Sana", "Nidhi", "Anjali", "Divya", "Pallavi", "Harnisha", "Simran", "Aditi", "Mansi", "Rutuja", "Sakshi", "Prachi"];
const LAST = ["Sharma", "Patil", "Deshmukh", "Kulkarni", "Joshi", "Mehta", "Nair", "Iyer", "Singh", "Khan", "Das", "Gaikwad", "Shelar", "Pawar", "Jadhav", "Bhosale", "Naik", "Reddy", "Rao", "Gupta", "Verma", "Chopra", "Banerjee", "Menon", "Shah", "Desai", "Kapoor", "Bose", "Thakur", "More", "Kale", "Chavan", "Shinde", "Mishra", "Yadav", "Pillai", "Sinha", "Agarwal", "Malhotra", "Bhat"];

const BRANCHES = ["CSE", "CSE", "CSE", "IT", "IT", "ECE", "ECE", "EEE", "MECH"];

interface DriveSpec {
  company: string; roleTitle: string; required: string[]; preferred: string[]; minCgpa?: number; maxBacklogs?: number;
  branches?: string[]; ctc: number; minutes: number; interviewer: string; plan: "closed" | "mid" | "new" | "draft";
  publishedDaysAgo: number; deadlineInDays: number; jd: string;
}
const DRIVES: DriveSpec[] = [
  { company: "Soylent Tech", roleTitle: "Java Developer", required: ["Java", "SQL", "OOP"], preferred: ["Spring Boot"], minCgpa: 6.5, ctc: 7, minutes: 30, interviewer: "Ms. Kulkarni", plan: "closed", publishedDaysAgo: 49, deadlineInDays: -30, jd: "Java developer for internal tooling. Strong Java, SQL and OOP. Spring Boot is a plus." },
  { company: "Vandelay Industries", roleTitle: "Data Engineer", required: ["Python", "SQL"], preferred: ["Pandas", "Linux"], minCgpa: 7, ctc: 11, minutes: 30, interviewer: "Mr. Iyer", plan: "closed", publishedDaysAgo: 42, deadlineInDays: -21, jd: "Data engineer building pipelines. Python and SQL required; Pandas and Linux preferred." },
  { company: "Wayne Digital", roleTitle: "Systems Engineer", required: ["C++", "Linux", "Data Structures"], preferred: ["System Design"], minCgpa: 7, branches: ["CSE", "ECE", "IT"], ctc: 13, minutes: 45, interviewer: "Dr. Sharma", plan: "closed", publishedDaysAgo: 35, deadlineInDays: -12, jd: "Systems engineer for low-level services. C++, Linux and Data Structures." },
  { company: "Acme Cloud", roleTitle: "Backend Engineer", required: ["Node.js", "Express", "SQL"], preferred: ["Docker"], minCgpa: 7, maxBacklogs: 0, ctc: 12, minutes: 30, interviewer: "Ms. Rao", plan: "mid", publishedDaysAgo: 28, deadlineInDays: 5, jd: "Backend engineer with Node.js, Express and SQL. Docker is a plus." },
  { company: "Globex Analytics", roleTitle: "Data Analyst", required: ["SQL", "Python"], preferred: ["Excel", "Tableau"], minCgpa: 6.5, ctc: 8, minutes: 30, interviewer: "Mr. Shah", plan: "mid", publishedDaysAgo: 24, deadlineInDays: 9, jd: "Analyst with SQL, Python and Excel. Tableau preferred." },
  { company: "Initech", roleTitle: "Software Engineer", required: ["Data Structures", "Git"], preferred: ["Testing", "React"], ctc: 9, minutes: 45, interviewer: "Ms. Nair", plan: "mid", publishedDaysAgo: 18, deadlineInDays: 14, jd: "Software engineer: Data Structures, Git and Testing. React is a plus." },
  { company: "Hooli Labs", roleTitle: "Frontend Developer", required: ["HTML", "CSS", "JavaScript", "React"], preferred: ["TypeScript"], minCgpa: 7, ctc: 10, minutes: 30, interviewer: "Mr. Desai", plan: "new", publishedDaysAgo: 8, deadlineInDays: 18, jd: "Frontend developer for product UI. React, JavaScript, HTML and CSS; TypeScript preferred." },
  { company: "Pied Piper", roleTitle: "Full-Stack Developer", required: ["React", "Node.js", "MongoDB"], preferred: ["Docker", "Git"], minCgpa: 7.5, maxBacklogs: 0, ctc: 14, minutes: 30, interviewer: "Ms. Bose", plan: "new", publishedDaysAgo: 4, deadlineInDays: 24, jd: "Full-stack developer. React, Node.js and MongoDB; Docker and Git preferred." },
  { company: "Stark Cloud", roleTitle: "DevOps Engineer", required: ["Linux", "Docker", "Git"], preferred: ["AWS", "Kubernetes"], minCgpa: 7, ctc: 12, minutes: 30, interviewer: "Mr. Kapoor", plan: "draft", publishedDaysAgo: 0, deadlineInDays: 30, jd: "DevOps engineer. Linux, Docker, Git; AWS and Kubernetes preferred." },
];

export interface DemoOfficer {
  _id: Types.ObjectId;
  name: string;
}

export interface DemoOptions {
  suffix: string;
  students: number;
  officers: DemoOfficer[];
  /** bcrypt hash of the demo password, given to the few students who can sign in (so the student calendar can be shown). */
  passwordHash: string;
  log: (m: string) => void;
}

export interface DemoLogin {
  name: string;
  email: string;
}

/** Removes what an earlier demo seed created in this college (synthetic students and everything hanging off them). */
async function clearSynthetic(): Promise<void> {
  const old = await User.find({ isSynthetic: true }).select("_id").lean();
  const ids = old.map((u) => u._id);
  const drives = await Drive.find({ $or: [{ isSynthetic: true }, { company: /\((A|B)\)$/ }] }).select("_id").lean();
  const dIds = drives.map((d) => d._id);
  await removeAccounts(ids.map(String)); // sign-in rows of the few demo students that could log in
  await Promise.all([
    Profile.deleteMany({ userId: { $in: ids } }),
    Roadmap.deleteMany({ userId: { $in: ids } }),
    Application.deleteMany({ $or: [{ userId: { $in: ids } }, { driveId: { $in: dIds } }] }),
    Decision.deleteMany({ $or: [{ userId: { $in: ids } }, { driveId: { $in: dIds } }] }),
    InterviewSlot.deleteMany({ $or: [{ userId: { $in: ids } }, { driveId: { $in: dIds } }] }),
    SignoffRequest.deleteMany({ studentId: { $in: ids } }),
    Appeal.deleteMany({ $or: [{ studentId: { $in: ids } }, { driveId: { $in: dIds } }] }),
    Assessment.deleteMany({ userId: { $in: ids } }),
    SkillTest.deleteMany({ userId: { $in: ids } }),
    EmailJob.deleteMany({ $or: [{ studentId: { $in: ids } }, { driveId: { $in: dIds } }] }),
    EmailBatch.deleteMany({ driveId: { $in: dIds } }),
    Intervention.deleteMany({ createdBy: DEMO_MARK }),
    Drive.deleteMany({ _id: { $in: dIds } }),
    User.deleteMany({ _id: { $in: ids } }),
  ]);
}

const pick = <T>(r: () => number, xs: T[]): T => xs[Math.floor(r() * xs.length)];
const between = (r: () => number, lo: number, hi: number) => lo + r() * (hi - lo);
const round1 = (n: number) => Math.round(n * 10) / 10;

export async function seedDemoTenant(opts: DemoOptions): Promise<{ stats: Record<string, number>; logins: DemoLogin[] }> {
  const { suffix, officers, log } = opts;
  const tenantId = getTenantId()!;
  const r = rng(suffix.charCodeAt(0) * 7919);
  const now = Date.now();
  const officer = () => pick(r, officers);
  const stats: Record<string, number> = {};

  await clearSynthetic();

  // ------------------------------------------------------------------ students, profiles and evidence
  interface Stu { _id: Types.ObjectId; name: string; email: string; q: number; arch: Arch; branch: string; onboarded: boolean }
  const students: Stu[] = [];
  const userDocs: unknown[] = [];
  const profileDocs: unknown[] = [];
  const testDocs: unknown[] = [];
  const paperDocs: unknown[] = [];
  const signoffDocs: unknown[] = [];

  const usedNames = new Set<string>();
  for (let i = 0; i < opts.students; i++) {
    const _id = new Types.ObjectId();
    let name = "";
    do name = `${pick(r, FIRST)} ${pick(r, LAST)}`;
    while (usedNames.has(name));
    usedNames.add(name);
    const email = `${name.toLowerCase().replace(/\s+/g, ".")}.${i}.${suffix}@synthetic.test`;
    const q = Math.pow(r(), 0.7);
    const arch = pick(r, ARCHS);
    const branch = pick(r, BRANCHES);
    const onboarded = r() < 0.9;
    const cgpa = round1(Math.min(9.8, Math.max(5.2, 5.4 + q * 4.2 + (r() - 0.5) * 0.6)));
    const backlogs = q < 0.12 ? 1 + Math.floor(r() * 3) : q < 0.3 ? (r() < 0.4 ? 1 : 0) : 0;
    const confirmed = r() < 0.82;
    const batch = i % 5 === 4 ? 2027 : 2026;
    const ago = (days: number) => new Date(now - days * DAY);
    const o = officer();
    userDocs.push({
      _id, role: "student", name, email, collegeEmail: email, branch, gradYear: batch, batchYear: batch, targetRole: arch.role,
      selfCgpa: round1(cgpa + (r() < 0.2 ? 0.1 : 0)), selfBacklogs: backlogs,
      ...(confirmed ? { cgpa, backlogs, academicConfirmedAt: ago(between(r, 3, 60)), academicConfirmedBy: o._id } : {}),
      consentAt: ago(between(r, 20, 70)), onboardingDone: onboarded, isSynthetic: true, createdAt: ago(between(r, 20, 75)),
    });

    const nSkills = 5 + Math.floor(r() * 4);
    const other = pick(r, ARCHS.filter((x) => x.key !== arch.key));
    const names = [...new Set([...arch.core, ...[...arch.extra].sort(() => r() - 0.5).slice(0, 2), ...other.core.slice(0, 2), ...[...arch.extra].sort(() => r() - 0.5)].map(canonicalLabel))].slice(0, nSkills);
    const skills = names.map((n) => ({ name: n, category: categoryOf(n), addedAt: ago(between(r, 10, 60)) }));
    const projects = onboarded && r() < 0.93
      ? [...arch.projects].sort(() => r() - 0.5).slice(0, 2 + Math.floor(r() * 2)).map((p) => ({ ...p, skills: p.skills.map(canonicalLabel).filter((s) => names.includes(s)), description: "", link: "", origin: "manual" })).filter((p) => p.skills.length).map((p) => (r() < 0.8 ? { ...p, origin: "github", link: `https://github.com/student${i}-${suffix}/${p.title.toLowerCase().replace(/\s+/g, "-")}`, repo: { fullName: `student${i}-${suffix}/${p.title.toLowerCase().replace(/\s+/g, "-")}`, url: `https://github.com/student${i}-${suffix}/${p.title.toLowerCase().replace(/\s+/g, "-")}`, description: p.title, language: "JavaScript", languages: ["JavaScript"], dependencies: [], topics: [], stars: Math.floor(r() * 6), pushedAt: new Date(now - between(r, 5, 90) * DAY), importedAt: new Date(now - between(r, 5, 60) * DAY), detectedSkills: p.skills } } : p))
      : [];
    const achievements = onboarded && r() < 0.3 ? [{ kind: pick(r, [...ACHIEVEMENT_KINDS]), title: pick(r, ["Hackathon finalist", "Open-source contribution", "Coding contest top 10%", "Campus tech fest winner"]), organization: "", date: "2025", description: "", link: "", skills: names.slice(0, 2) }] : [];
    const confirmations: unknown[] = [];
    const bundleSkills: string[] = [];
    const pv = 0.3 + 0.65 * q;
    for (const s of names) {
      const roll = r();
      const pvs = arch.core.map(canonicalLabel).includes(s) ? 0.3 + 0.7 * q : pv;
      const stale = r() < 0.07; // proof older than a year: listed but no longer counts
      const at = ago(stale ? between(r, 370, 480) : between(r, 4, 160));
      if (roll < pvs * 0.42) {
        const by = officer();
        confirmations.push({ skill: s, by: by._id, byName: by.name, note: pick(r, ["Reviewed project evidence", "Verified in a walkthrough", "Checked repository and demo"]), at });
        if (r() < 0.6) signoffDocs.push({ studentId: _id, skill: s, skillKey: normSkill(s), note: "Please review my project for this skill.", status: "approved", decidedBy: String(by._id), decidedByName: by.name, decidedAt: at, decisionNote: "Evidence reviewed and confirmed.", createdAt: new Date(at.getTime() - 2 * DAY) });
      } else if (roll < pvs * 0.82) {
        const pct = Math.round(80 + r() * 17);
        testDocs.push({ userId: _id, skill: s, attemptNo: 1 + Math.floor(r() * 2), questions: [], answers: [], status: "passed", correct: Math.round(pct / 10), total: 10, percent: pct, source: "template", startedAt: new Date(at.getTime() - 25 * 60000), expiresAt: new Date(at.getTime() - 5 * 60000), completedAt: at, createdAt: at });
      } else if (roll < pvs) bundleSkills.push(s);
    }
    if (bundleSkills.length) {
      const at = ago(between(r, 6, 120));
      const pct = Math.round(74 + r() * 21);
      paperDocs.push({ userId: _id, kind: "bundle", bundleId: `${arch.key}-stack`, skills: bundleSkills, status: "passed", perSkill: bundleSkills.map((s) => ({ skill: s, correct: 4, total: 5, passed: true })), percent: pct, passedSkills: bundleSkills, minutes: 30, startedAt: new Date(at.getTime() - 40 * 60000), expiresAt: new Date(at.getTime() - 10 * 60000), completedAt: at, createdAt: at });
    }
    profileDocs.push({ userId: _id, stepsDone: onboarded ? [1, 2, 3, 4, 5, 6, 7] : Array.from({ length: 1 + Math.floor(r() * 4) }, (_, k) => k + 1), skills, projects, achievements, confirmations });
    students.push({ _id, name, email, q, arch, branch, onboarded });
  }
  await bulk(User, userDocs);
  await bulk(Profile, profileDocs);
  await bulk(SkillTest, testDocs);
  await bulk(Assessment, paperDocs);
  stats.students = students.length;

  // ------------------------------------------------------------------ drives
  const driveDocs = await Drive.create(
    DRIVES.map((d, idx) => {
      const base = new Date(now + d.deadlineInDays * DAY);
      // Interview days: closed drives are in the past; the three "mid" drives interview from today onwards (so the student calendar has today and tomorrow filled).
      const winStart = (day: number) => { const t = new Date(now + (d.plan === "closed" ? d.deadlineInDays + 6 + day : d.plan === "mid" ? idx % 3 + day : d.deadlineInDays + 4 + idx % 3 + day) * DAY); t.setHours(9, 30, 0, 0); return t; };
      return {
        company: d.company, roleTitle: d.roleTitle, jdText: d.jd, deadline: base, status: d.plan === "draft" ? "draft" : "published",
        requiredSkills: d.required, preferredSkills: d.preferred, minCgpa: d.minCgpa, maxBacklogs: d.maxBacklogs, allowedBranches: d.branches ?? [],
        ctcLpa: d.ctc, interviewMinutes: d.minutes, interviewer: d.interviewer,
        meetingUrl: `https://meet.jit.si/Praman-${d.company.replace(/\W+/g, "")}-${d.roleTitle.replace(/\W+/g, "")}`, // a real, free Jitsi room, so Join works in a demo
        availability: [0, 1].map((day) => ({ start: winStart(day), end: new Date(winStart(day).getTime() + 8 * HOUR) })),
        suggestedBy: "officer", isSynthetic: true,
        ...(d.plan === "draft" ? {} : { publishedAt: new Date(now - d.publishedDaysAgo * DAY), publishedBy: officers[0]._id }),
        createdAt: new Date(now - (d.publishedDaysAgo + 1) * DAY),
      };
    }),
  );
  const published = await Drive.find({ status: "published" }); // includes any real drives the officers already made
  stats.drives = published.length;

  // ------------------------------------------------------------------ roadmaps (built from the real profile + the demand the drives just created)
  const roadmapDocs: unknown[] = [];
  for (const s of students) {
    if (!s.onboarded || r() > 0.8) continue;
    try {
      const ctx = await buildRoadmapContext(String(s._id));
      const ms = buildTemplateRoadmap(ctx);
      const ledger = new Map(buildLedger(ctx).map((l) => [l.id, l.text]));
      const doneN = Math.floor(r() * ms.length * (0.25 + 0.75 * s.q) + (r() < 0.5 ? 1 : 0));
      roadmapDocs.push({
        userId: s._id, status: "ready", targetRole: s.arch.role, source: "template", model: "offline-template", fingerprint: profileFingerprint(ctx),
        summary: "Offline roadmap built from the student's profile and the skills this college's drives ask for.", generatedAt: new Date(now - between(r, 2, 40) * DAY),
        milestones: ms.map((m, i) => ({ key: m.key, skill: m.skill, evidenceState: m.evidenceState, whyItMatters: m.whyItMatters, evidenceUsed: m.evidenceUsed.map((id) => ledger.get(id)).filter(Boolean), task: m.task, completionCheck: m.completionCheck, done: i < doneN, doneAt: i < doneN ? new Date(now - between(r, 1, 30) * DAY) : undefined })),
      });
    } catch { /* no target role: skipped */ }
  }
  await bulk(Roadmap, roadmapDocs);
  stats.roadmaps = roadmapDocs.length;

  // ------------------------------------------------------------------ eligibility, applications, shortlists, interviews
  const ctxs: Map<string, StudentContext> = await loadStudentContexts(students.map((s) => s._id), { createMissing: false });
  const userById = new Map(students.map((s) => [String(s._id), s]));
  const appDocs: Array<Record<string, unknown>> = [];
  const decisionDocs: unknown[] = [];
  const slotDocs: Array<Record<string, unknown>> = [];
  const batchDocs: unknown[] = [];
  const jobDocs: unknown[] = [];
  const appealCandidates: Array<{ student: Stu; drive: (typeof published)[number]; ruleId: string; message: string }> = [];
  const auditJobs: Array<() => Promise<unknown>> = [];

  for (const drive of published) {
    const spec = DRIVES.find((d) => d.company === drive.company && (drive as unknown as { isSynthetic?: boolean }).isSynthetic);
    const plan = spec?.plan ?? "new";
    const deadline = drive.deadline ? drive.deadline.getTime() : now + 14 * DAY;
    const opened = (drive.publishedAt ?? drive.createdAt ?? new Date(now - 7 * DAY)).getTime();
    const applicants: Array<{ student: Stu; result: ReturnType<typeof evaluateEligibility>; match: ReturnType<typeof matchFor>; appId: Types.ObjectId; decisionId: Types.ObjectId; at: Date }> = [];

    for (const s of students) {
      if (!s.onboarded) continue;
      const ctx = ctxs.get(String(s._id))!;
      const result = evaluateEligibility({ minCgpa: drive.minCgpa, maxBacklogs: drive.maxBacklogs, requiredSkills: drive.requiredSkills, preferredSkills: drive.preferredSkills, allowedBranches: drive.allowedBranches ?? [] }, ctx.academics, ctx.views.map((v) => ({ name: v.name, status: v.status })));
      const academicFail = result.reasons.find((x) => x.ruleId !== "required_skills" && x.status === "not_met");
      if (academicFail) {
        if (deadline > now) appealCandidates.push({ student: s, drive, ruleId: academicFail.ruleId, message: academicFail.message });
        continue;
      }
      const match = matchFor(ctx, drive);
      if (match.tab !== "ready" || r() > 0.8) continue;
      const at = new Date(opened + r() * Math.max(DAY, Math.min(now, deadline) - opened));
      applicants.push({ student: s, result, match, appId: new Types.ObjectId(), decisionId: new Types.ObjectId(), at });
    }

    const proposal = proposeShortlist(
      applicants.map((a): Applicant => ({ applicationId: String(a.appId), name: a.student.name, result: a.result, appliedAt: a.at })),
      Math.max(1, Math.ceil(applicants.length * (plan === "closed" ? 0.42 : 0.38))),
    );
    const proposed = new Map(proposal.proposed.map((p) => [p.applicationId, p]));
    const shortlistable = plan === "closed" || plan === "mid";
    // The auto-proposal only lists applicants whose required skills are all Verified. Officers can add more by judgement, as in the real flow.
    const chosen = new Set(proposal.proposed.map((p) => p.applicationId));
    const target = Math.ceil(applicants.length * (plan === "closed" ? 0.45 : 0.3));
    for (const a of [...applicants].sort((x, y) => y.match.match.score - x.match.match.score)) {
      if (chosen.size >= target) break;
      if (a.result.verdict !== "not_eligible") chosen.add(String(a.appId));
    }
    let slotNo = 0;
    const perDay = Math.floor(480 / (drive.interviewMinutes ?? 30));
    const win = drive.availability ?? [];
    const slotFor = () => {
      const w = win[Math.min(win.length - 1, Math.floor(slotNo / perDay))];
      const start = new Date((w?.start ? new Date(w.start).getTime() : now + 3 * DAY) + (slotNo % perDay) * (drive.interviewMinutes ?? 30) * 60000);
      slotNo++;
      return { start, end: new Date(start.getTime() + (drive.interviewMinutes ?? 30) * 60000) };
    };
    const shortlistedIds: Types.ObjectId[] = [];
    const o = officer();
    let scheduled = 0;

    for (const a of applicants) {
      const p = proposed.get(String(a.appId));
      const history: Array<Record<string, unknown>> = [{ stage: "applied", at: a.at, by: String(a.student._id) }];
      let stage = "applied";
      let offer: Record<string, unknown> | undefined;
      let proposalDoc: Record<string, unknown> | undefined;
      const feedback: Array<Record<string, unknown>> = [];
      const shortAt = new Date(Math.min(now - HOUR, a.at.getTime() + between(r, 1, 6) * DAY));
      if (shortlistable && chosen.has(String(a.appId)) && (plan === "closed" || r() < 0.85)) {
        stage = "shortlisted";
        history.push({ stage: "shortlisted", at: shortAt, by: String(o._id), note: "Approved from the proposed shortlist" });
        if (p) proposalDoc = { score: p.score, reasons: p.reasons, proposedAt: shortAt };
        shortlistedIds.push(a.student._id);
        const schedule = plan === "closed" || (plan === "mid" && scheduled < 6 && r() < 0.65);
        if (schedule) {
          const slot = slotFor();
          scheduled++;
          stage = "interview_scheduled";
          history.push({ stage: "interview_scheduled", at: new Date(shortAt.getTime() + DAY), by: String(o._id), note: slot.start.toISOString() });
          slotDocs.push({ driveId: drive._id, applicationId: a.appId, userId: a.student._id, interviewer: drive.interviewer, ...slot, status: "confirmed", createdBy: o._id });
          if (plan === "closed") {
            const won = a.student.q > 0.3 && r() < 0.75;
            if (won) {
              const status = pick(r, ["accepted", "accepted", "accepted", "offered", "declined"]);
              stage = "offered";
              offer = { ctc: round1((drive.ctcLpa ?? 8) * between(r, 0.95, 1.1)), status };
              history.push({ stage: "offered", at: new Date(slot.end.getTime() + 2 * DAY), by: String(o._id) });
              feedback.push({ by: String(o._id), byName: o.name, text: "Strong fundamentals and clear communication.", at: slot.end });
            } else {
              stage = "rejected";
              history.push({ stage: "rejected", at: new Date(slot.end.getTime() + 2 * DAY), by: String(o._id), note: "Not selected after the interview" });
              feedback.push({ by: String(o._id), byName: o.name, text: pick(r, ["Needs more depth in core concepts.", "Good attitude; coding speed was below the bar.", "Struggled with the system design discussion."]), at: slot.end });
            }
          }
        }
      } else if (plan === "closed") {
        stage = r() < 0.07 ? "withdrawn" : "rejected";
        history.push({ stage, at: new Date(Math.min(now - DAY, deadline + DAY)), by: String(o._id), note: stage === "rejected" ? "Not shortlisted for this drive" : "Withdrawn by the student" });
      }
      decisionDocs.push({
        _id: a.decisionId, userId: a.student._id, driveId: drive._id, eligible: true, verdict: a.result.verdict, reasons: a.result.reasons,
        inputSnapshot: { cgpa: ctxs.get(String(a.student._id))!.academics.cgpa ?? null, backlogs: ctxs.get(String(a.student._id))!.academics.backlogs ?? null, criteria: { minCgpa: drive.minCgpa ?? null, maxBacklogs: drive.maxBacklogs ?? null, required: drive.requiredSkills, preferred: drive.preferredSkills }, match: { score: a.match.match.score, bucket: a.match.match.bucket } },
        inputHash: `${drive._id}:${a.student._id}`, createdAt: a.at,
      });
      appDocs.push({
        _id: a.appId, userId: a.student._id, driveId: drive._id, stage, stageHistory: history, feedback, ...(offer ? { offer } : {}), verdictAtApply: a.result.verdict,
        match: { score: a.match.match.score, bucket: a.match.match.bucket, at: a.at }, decisionId: a.decisionId, ...(proposalDoc ? { proposal: proposalDoc } : {}), createdAt: a.at, updatedAt: new Date(String(history[history.length - 1].at)),
      });
      auditJobs.push(() => append(String(a.student._id), "application.created", { applicationId: String(a.appId), driveId: String(drive._id), verdict: a.result.verdict }));
      if (stage !== "applied") auditJobs.push(() => append(String(o._id), "shortlist.approved", { applicationId: String(a.appId), driveId: String(drive._id), proposed: Boolean(p) }));
    }

    // One email batch per drive that shortlisted anyone; a couple of failures on the first so the retry panel has something to show.
    if (shortlistedIds.length) {
      const batchId = new Types.ObjectId();
      const at = new Date(Math.min(now - HOUR, opened + 9 * DAY));
      batchDocs.push({ _id: batchId, driveId: drive._id, createdBy: String(o._id), templateType: SHORTLIST_TEMPLATE, subject: `You are shortlisted: ${drive.company} (${drive.roleTitle})`, note: "Interview slots will follow.", recipients: shortlistedIds.length, createdAt: at });
      shortlistedIds.forEach((sid, k) => {
        const st = userById.get(String(sid))!;
        const failed = drive.company === "Soylent Tech" && k < 2;
        jobDocs.push({
          batchId, driveId: drive._id, studentId: sid, templateType: SHORTLIST_TEMPLATE, key: emailJobKey({ tenantId, driveId: String(drive._id), studentId: String(sid), templateType: SHORTLIST_TEMPLATE }), to: st.email,
          status: failed ? "failed" : "sent", attempts: failed ? 3 : 1, sentAt: failed ? undefined : new Date(at.getTime() + 60000), messageId: failed ? undefined : `<seed-${k}@praman.test>`, lastError: failed ? "Mailbox unavailable (550)" : undefined, createdAt: at,
        });
      });
    }
  }
  await bulk(Decision, decisionDocs);
  await bulk(Application, appDocs);
  // A few students with interviews still ahead can sign in (demo1234), so the student calendar can be shown.
  // The first one's interview starts in about 12 minutes, so the Join button is about to open (re-run the seed just before a demo).
  const picks: Stu[] = [];
  for (const sd of slotDocs.filter((x) => (x.start as Date).getTime() > now).sort((a, b) => (a.start as Date).getTime() - (b.start as Date).getTime())) {
    const st = userById.get(String(sd.userId));
    if (st && !picks.includes(st)) picks.push(st);
    if (picks.length === 3) break;
  }
  const soon = slotDocs.find((x) => picks[0] && String(x.userId) === String(picks[0]._id));
  if (soon) {
    const mins = (soon.end as Date).getTime() - (soon.start as Date).getTime();
    soon.start = new Date(now + 12 * 60_000);
    soon.end = new Date(now + 12 * 60_000 + mins);
  }
  const logins: DemoLogin[] = [];
  for (const p of picks) {
    await setCredential(String(p._id), opts.passwordHash);
    logins.push({ name: p.name, email: p.email });
  }
  await bulk(InterviewSlot, slotDocs);
  await bulk(EmailBatch, batchDocs);
  await bulk(EmailJob, jobDocs);
  stats.applications = appDocs.length;
  stats.interviews = slotDocs.length;
  stats.emails = jobDocs.length;

  // ------------------------------------------------------------------ sign-off queue (pending and declined; approved ones were created with the confirmations)
  const unproven: Array<{ student: Stu; skill: string; backed: boolean }> = [];
  for (const s of students) {
    if (!s.onboarded) continue;
    for (const v of ctxs.get(String(s._id))!.views) if (v.tier !== "verified") unproven.push({ student: s, skill: v.name, backed: v.tier === "project_backed" });
  }
  const pool = unproven.filter((u) => u.backed).sort(() => r() - 0.5);
  const usedPairs = new Set<string>();
  const take = (n: number) => pool.filter((u) => !usedPairs.has(`${u.student._id}:${u.skill}`)).slice(0, n).map((u) => (usedPairs.add(`${u.student._id}:${u.skill}`), u));
  const pending = take(12);
  const declined = take(5);
  for (const u of pending) signoffDocs.push({ studentId: u.student._id, skill: u.skill, skillKey: normSkill(u.skill), note: `Built a project using ${u.skill}; please review it.`, status: "pending", createdAt: new Date(now - between(r, 0.2, 6) * DAY) });
  for (const u of declined) {
    const o = officer();
    signoffDocs.push({ studentId: u.student._id, skill: u.skill, skillKey: normSkill(u.skill), note: "Please verify this skill.", status: "declined", decidedBy: String(o._id), decidedByName: o.name, decidedAt: new Date(now - between(r, 3, 20) * DAY), decisionNote: "The linked project does not show hands-on use yet. Add a repository and ask again.", createdAt: new Date(now - between(r, 21, 28) * DAY) });
  }
  await bulk(SignoffRequest, signoffDocs);
  stats.signoffs = signoffDocs.length;

  // ------------------------------------------------------------------ appeals (students blocked by an academic rule on a drive that is still open)
  const seenAppeal = new Set<string>();
  const appealPicks = appealCandidates.sort(() => r() - 0.5).filter((c) => {
    const k = `${c.student._id}:${c.drive._id}`;
    if (seenAppeal.has(k)) return false;
    seenAppeal.add(k);
    return true;
  }).slice(0, 12);
  const appealDocs = appealPicks.map((c, k) => {
    const decided = k >= 6;
    const o = officer();
    const accepted = k >= 6 && k < 9;
    return {
      driveId: c.drive._id, studentId: c.student._id, ruleId: c.ruleId, ruleMessage: c.message,
      reason: pick(r, ["I cleared my backlog last semester and the result is yet to be updated.", "My CGPA crossed the cut-off after the latest results.", "I have strong project and test evidence for this role and request an exception."]),
      status: decided ? (accepted ? "accepted" : "rejected") : "pending", active: true,
      ...(decided ? { decidedBy: String(o._id), decidedByName: o.name, decidedAt: new Date(now - between(r, 1, 8) * DAY), decisionNote: accepted ? "Exception granted for this drive." : "The cut-off is a hard requirement set by the recruiter." } : {}),
      createdAt: new Date(now - between(r, 1, 10) * DAY),
    };
  });
  await bulk(Appeal, appealDocs);
  stats.appeals = appealDocs.length;

  // ------------------------------------------------------------------ training sessions with a baseline, so the gain report has a before and after
  const lacking = new Map<string, Stu[]>();
  const wanted = [...new Set(published.flatMap((d) => [...d.requiredSkills, ...d.preferredSkills]))];
  for (const skill of wanted) {
    const who = students.filter((s) => s.onboarded && !ctxs.get(String(s._id))!.views.some((v) => normSkill(v.name) === normSkill(skill) && v.tier === "verified"));
    if (who.length >= 8) lacking.set(skill, who);
  }
  const topSkills = [...lacking.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 3);
  const appsBefore = (ids: Types.ObjectId[], before: number) => appDocs.filter((a) => ids.some((i) => i.equals(a.userId as Types.ObjectId)) && (a.createdAt as Date).getTime() < before);
  const gainTests: unknown[] = [];
  const gainProfile: Array<{ id: Types.ObjectId; skill: string }> = [];
  for (const [k, [skill, who]] of topSkills.entries()) {
    const group = who.slice(0, 10);
    const ids = group.map((g) => g._id);
    const completed = k < 2;
    const base = now - (completed ? 38 : 0) * DAY;
    const done = completed ? new Date(now - 26 * DAY) : undefined;
    const apps = appsBefore(ids, base);
    await Intervention.create({
      skill, studentIds: ids, plannedFor: completed ? new Date(now - 30 * DAY) : new Date(now + 6 * DAY), note: `Workshop for students who cannot yet prove ${skill}.`, status: completed ? "completed" : "planned", completedAt: done,
      createdBy: DEMO_MARK, baseline: { at: new Date(base), verifiedIds: [], applied: apps.length, shortlisted: apps.filter((a) => ["shortlisted", "interview_scheduled", "offered"].includes(String(a.stage))).length }, createdAt: new Date(base),
    });
    if (completed) {
      const gained = group.slice(0, k === 0 ? 7 : 4);
      for (const g of gained) {
        const at = new Date(now - between(r, 10, 24) * DAY);
        const pct = Math.round(82 + r() * 14);
        gainTests.push({ userId: g._id, skill, attemptNo: 1, questions: [], answers: [], status: "passed", correct: Math.round(pct / 10), total: 10, percent: pct, source: "template", startedAt: new Date(at.getTime() - 25 * 60000), expiresAt: new Date(at.getTime() - 5 * 60000), completedAt: at, createdAt: at });
        gainProfile.push({ id: g._id, skill });
      }
    }
    await append(String(officers[0]._id), "intervention.planned", { skill, students: ids.length }, `skill:${skill.toLowerCase()}`);
  }
  await bulk(SkillTest, gainTests);
  for (const g of gainProfile) await Profile.updateOne({ userId: g.id, "skills.name": { $ne: g.skill } }, { $push: { skills: { name: g.skill, category: categoryOf(g.skill), addedAt: new Date(now - 30 * DAY) } } });
  stats.interventions = topSkills.length;

  // ------------------------------------------------------------------ weekly demand history (what the drives published up to each week asked for)
  const weeks: Array<Record<string, unknown>> = [];
  for (let w = 7; w >= 0; w--) {
    const end = now - w * 7 * DAY;
    const live = published.filter((d) => (d.publishedAt ?? d.createdAt ?? new Date(0)).getTime() <= end);
    const map = new Map<string, { skill: string; drives: number }>();
    for (const d of live) {
      for (const s of new Set([...d.requiredSkills, ...d.preferredSkills].map(normSkill))) {
        const label = [...d.requiredSkills, ...d.preferredSkills].find((x) => normSkill(x) === s) ?? s;
        const row = map.get(s) ?? { skill: label, drives: 0 };
        row.drives++;
        map.set(s, row);
      }
    }
    if (live.length) weeks.push({ week: weekOf(new Date(end)), total: live.length, skills: [...map.values()], recordedAt: new Date(end) });
  }
  for (const w of weeks) await DemandSnapshot.updateOne({ week: w.week as string }, { $set: w }, { upsert: true });
  void driveDocs;

  // ------------------------------------------------------------------ audit trail (hash-chained, sequential by design)
  for (const job of auditJobs) await job();
  await append("system", "seed.demo_completed", stats);
  log(`  ${suffix.toUpperCase()}: ${Object.entries(stats).map(([k, v]) => `${v} ${k}`).join(", ")}`);
  return { stats, logins };
}
