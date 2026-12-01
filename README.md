# Praman

A campus placement MVP with exactly two roles.

> A student builds their profile once, gets a roadmap based on their own work, and sees which campus drives they qualify for.
> The Placement Officer manages those drives, shortlists and interviews in one place.

No Docker anywhere.

## Features

### Student

| Area | What it does |
| --- | --- |
| Onboarding | 7-step wizard, one screen per step, progress saved. Resume PDF upload with deterministic suggestions, academics, skills, projects, GitHub import |
| Skill profile | Evidence-based tiers (Claimed, Project-backed, Verified), computed every time, proofs expire after one year, per-skill history |
| GitHub | OAuth through Better Auth; repo picker validates ownership and non-fork on the server; repo contents are read only after the student confirms |
| Roadmap | Personal AI roadmap built from the student's own evidence ledger, with milestones, an offline template when no model key is set, and an "update available" flag when the profile changes |
| Target companies | Pick target companies/roles and see a gap breakdown against them |
| Drives | Every published drive with a plain-language eligibility explanation, apply, appeal a failed CGPA/backlog/branch rule, 10-minute drive qualifier when one or two verified skills short |
| Practice | Stack assessments and single-skill tests that can verify a skill |
| AI Mock Interview | 3 rounds (aptitude, machine coding in an external sandbox, live voice interview with a 3D interviewer) plus a report. Practice only, never affects eligibility |
| Interviews | Scheduled interview slots confirmed by the officer |
| Sign-off request | Ask an officer to sign off a skill |
| Badges / proof links | Public proof link showing only the verified skills the student picked, can be switched off |
| Privacy | Consent, data export and erase |

### Placement Officer

| Area | What it does |
| --- | --- |
| Drives | Paste a JD, AI suggests must-have and good-to-have skills and cutoffs, the officer reviews and publishes |
| Students | Cohort list, confirm academic records (CGPA, backlogs, branch) and skills |
| Shortlist | Ranked proposal with a reason per candidate, review first, approve, then emails are queued |
| Interviews | Conflict-free slot suggestions, confirm, students see them |
| Sign-offs and appeals | Approve or decline skill sign-offs and eligibility appeals |
| Cohort and analytics | Heatmap by branch/batch (groups under 3 never shown as percentages), recruiter demand against verified students, training sessions with before/after results |
| Reports | Placement reports for the college |
| Audit | Hash-chained audit log and a `Decision` row for every application |

## Workflow

```
Student                                         Officer
-------                                         -------
register / sign in
  -> 7-step onboarding (resume, academics,
     skills, projects, GitHub)
  -> skill profile (Claimed / Project-backed)
  -> practice, skill tests, mock interview
     (can make a skill Verified)         <----  confirms CGPA, backlogs, skills,
  -> AI roadmap, target companies               approves sign-offs and appeals
                                                paste JD -> AI suggests skills
                                                -> review -> publish drive
  -> sees drives + eligibility explanation
  -> applies  (Decision + audit entry)
                                                shortlist proposal (read-only)
                                                -> review -> approve
                                                -> emails queued (Nodemailer worker)
                                                interview slots -> confirm
  -> sees interview slot
                                                cohort heatmap, demand, reports
```

1. **Sign in**: Better Auth session cookie (8 h). Every request runs inside the user's college (`tenantId`), so a college never sees another's data.
2. **Onboard**: each wizard step saves on its own and the student resumes at the first missing step.
3. **Build evidence**: GitHub repos, assessments, skill tests and officer confirmations move a skill up a tier. AI inference and resume mentions never verify anything.
4. **Publish drives**: the officer's JD is parsed by AI as a suggestion only; the officer edits and publishes.
5. **Eligibility and apply**: published rules plus officer-confirmed academics decide the result, never a model.
6. **Shortlist and interviews**: propose, review, approve, queue emails, suggest slots, confirm.

## Rules the code enforces (covered by tests)

1. Skills have three trust tiers, computed from evidence every time and never stored: **Claimed** (listed, nothing verifies it), **Project-backed** (a GitHub-imported repo that uses it) and **Verified** (a passed skill test, stack assessment or drive qualifier, a mock result that meets the rubric, or a Placement Officer's confirmation). The older Self-declared / Evidence linked / Verified status is still returned. A resume mention, repository language, typed project, roadmap tick or AI inference never verifies a skill. A mock interview or a roadmap repository submission can make a skill Project-backed (from transcript-verified quotes, or a validated own repo), never Verified. Proofs last a year: an expired skill counts as Claimed until a test or officer sign-off renews it; evidence with no date never expires.
2. GitHub: nothing is selected for the student. Ownership and `fork === false` are validated on the server for the picker, direct `owner/repo` submission and any GitHub link typed into a project. Repository contents are read only after the student confirms the selection.
3. Eligibility uses published drive rules and officer-confirmed academic records (CGPA, backlogs, branch). A missing record is "Needs confirmation". A drive's must-have skills are matched by tier weight (verified 1.0, project-backed 0.7, claimed 0.25, missing 0): 80% or more with no missing must-have is Auto-shortlisted, 60% or more Borderline, otherwise Below threshold. Good-to-have skills only rank. Students can apply when they are at least Borderline; one or two verified skills short, a 10-minute drive qualifier opens the drive. A practice attempt never affects eligibility. A student can appeal a failed CGPA, backlog or branch rule (never a skill gap); only an officer's accepted appeal lifts that gate, for that one drive, and it is recorded in the decision and audit log.
4. Every query is scoped to the user's college (`tenantPlugin`). Officers cannot see another college's students, drives or resumes.
5. AI is used for roadmap writing, JD parsing (must-have and good-to-have skills, cutoffs: the officer reviews before publishing), assessment questions (each checked by an independent solve) and mock-interview questions/grading. It never decides eligibility, a tier or a shortlist bucket. Without a model key the app says so instead of faking output.
6. Approving a shortlist always shows a review first. Confirming queues one email per student in MongoDB (unique per college, drive, student and template) before the officer gets a 202; a Nodemailer worker sends with retries and backoff and recovers stale locks. Without SMTP settings the API answers `503 email_not_configured`. Delivery is at-least-once: a crash after the server accepted a message but before it was recorded can repeat one email.
7. Officers decide sign-offs: a student can ask for a skill to be signed off, the officer approves or declines, and an approval is a normal officer confirmation. There is no mentor role.
8. Officer planning views read only this college: a cohort heatmap by branch/batch (groups under 3 students are never shown as percentages), recruiter demand from the college's own published drives against verified students, and planned training sessions with before/after results that are labelled as a change, not a cause.
9. Each skill has a history (proofs added, expired, renewed, sign-offs) visible only to the student. A public proof link shows only the verified skills the student picked and can be turned off; turning links off stops every earlier link.

## Prerequisites

- Node 20+ and npm 10+
- MongoDB: an Atlas cluster or a local `mongod`
- Tests need no setup: `mongodb-memory-server` downloads a `mongod` binary on first run into `.cache/` (set `MONGOMS_MD5_CHECK=false` is already configured in `apps/api/vitest.config.ts`).

## Setup

```powershell
npm install
Copy-Item .env.example .env   # then fill it in
```

| Variable | Notes |
| --- | --- |
| `MONGODB_URI` | Atlas connection string, or `mongodb://127.0.0.1:27017/praman` |
| `JWT_SECRET` | any long random string (signs the interview WebSocket tickets and public proof links) |
| `BETTER_AUTH_SECRET` | encrypts the stored GitHub access token. Set it explicitly in production and keep it stable; falls back to `JWT_SECRET` |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` / `BETTER_AUTH_URL` | GitHub OAuth app run through Better Auth (scopes `read:user user:email`). Callback URL to register on GitHub: `<BETTER_AUTH_URL>/api/auth/callback/github` (production: the Vercel origin). Optional: without them students use manual projects |
| `NVIDIA_API_KEY` / `NVIDIA_MODEL` | optional. Without a key the roadmap and JD suggestions use labelled offline templates |
| `WEB_ORIGIN` / `API_PORT` | `http://localhost:3000` / `4000` |
| `AI_CACHE_ONLY` | `true` = never call NVIDIA, use cache and offline templates |

## Run

```powershell
npm run migrate:auth   # one-off, idempotent: moves passwords and GitHub links from older databases into Better Auth (see DECISIONS.md)
npm run seed          # idempotent: only adds what is missing. `-- --reset` is the only way it drops data
npm run dev           # API on :4000 and web on :3000
npm test              # vitest (api + shared)
npm run typecheck
npm run build -w @praman/web
```

The seed never runs automatically and never resets a database unless you pass `--reset`.
Demo logins (password `demo1234`): `officer.a@demo.test`, `officer.b@demo.test`, and a brand-new student `student.a@demo.test` for walking through onboarding. Students can also register themselves on the login page.

## Existing data

The redesign is compatible with existing databases. Old students open the wizard at their first missing step. Skills they already had are carried over as Self-declared entries. Old collections (viva sessions, attestations, mail, credentials and so on) are left untouched but no longer used. Mentor and recruiter accounts remain in the database but can no longer sign in.

Databases created before Better Auth owned sessions need `npm run migrate:auth` once (re-run it after deploying; it only adds rows and is idempotent). Everyone signs in once more, and students who had connected GitHub keep GitHub sign-in but press **Connect GitHub** again before repositories can be listed.

## Layout

```
packages/shared   pure logic: skill status, eligibility, shortlist, slots, resume extraction, roadmap template
apps/api          Express + Mongoose (tenant plugin, decision history, modules/*), AI gateway in src/ai
apps/web          Next.js App Router UI (wizard, student dashboard, officer pages)
```

See `DECISIONS.md` for design choices and `ARCHITECTURE.md` for how the pieces fit.
