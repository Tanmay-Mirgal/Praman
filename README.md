<div align="center">

# Praman

**Evidence-based campus placement platform.**
Students prove their skills. Placement officers run drives. Eligibility is decided by rules, never by a model.

![Node](https://img.shields.io/badge/Node-20%2B-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-14-000000?logo=next.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-000000?logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose%208-47A248?logo=mongodb&logoColor=white)
![Tests](https://img.shields.io/badge/tests-vitest-6E9F18?logo=vitest&logoColor=white)

[Features](#features) · [Workflow](#workflow) · [Architecture](#architecture) · [Quick start](#quick-start) · [Configuration](#configuration) · [Rules](#rules-the-code-enforces) · [Docs](#documentation)

</div>

---

## Overview

Praman is a campus-placement MVP with exactly two roles.

| Role | Purpose |
| --- | --- |
| **Student** | Builds a profile once, gets a roadmap based on their own work, sees which campus drives they qualify for and why. |
| **Placement Officer** | Publishes drives from a pasted JD, confirms academic records and skills, approves shortlists, schedules interviews, tracks the cohort. |

Design principles:

- **Evidence over claims.** A skill is only *Verified* by a passed assessment or an officer's confirmation. Resume mentions, repo languages and AI inference never verify anything.
- **AI assists, rules decide.** Models write roadmaps, parse JDs and generate practice questions. They never decide eligibility, a skill tier or a shortlist.
- **Multi-tenant by construction.** Every query is scoped to the user's college. One college can never see another's students, drives or resumes.
- **Honest failure.** Missing credentials surface as explicit states (`503 ai_not_configured`, labelled offline roadmap), never fake output.

## Features

### Student

| Area | What you get |
| --- | --- |
| **Onboarding** | 7-step wizard, one screen per step, progress saved. Resume PDF upload with deterministic suggestions. |
| **Skill profile** | Three trust tiers (Claimed, Project-backed, Verified), computed from evidence every time. Proofs expire after a year. Per-skill history. |
| **GitHub import** | OAuth sign-in or connect. Ownership and non-fork are validated on the server. Repo contents are read only after the student confirms. |
| **AI roadmap** | Personal plan built from the student's own evidence, with milestones and an "update available" flag when the profile changes. Labelled offline template when no model key is set. |
| **Target companies** | Choose target companies and see a gap breakdown against each. |
| **Drives** | Every published drive with a plain-language eligibility explanation. Apply, appeal a failed CGPA/backlog/branch rule, or take a 10-minute qualifier when one or two verified skills short. |
| **Practice** | Stack assessments and single-skill tests that can verify a skill. |
| **AI Mock Interview** | Three rounds: aptitude, machine coding in an external sandbox, and a live voice interview with a 3D interviewer. Ends with a report. Practice only, never affects eligibility. |
| **Interviews** | Confirmed interview slots, with a Join button when the slot is near. |
| **Sign-off requests** | Ask an officer to sign off a skill. |
| **Proof links** | Public link showing only the verified skills the student picked. Can be switched off. |
| **Privacy** | Consent controls, data export and erase. |

### Placement Officer

| Area | What you get |
| --- | --- |
| **Drives** | Paste a JD, AI suggests must-have and good-to-have skills and cutoffs, the officer reviews and publishes. |
| **Students** | Cohort list. Confirm CGPA, backlogs, branch and skills. |
| **Shortlist** | Ranked proposal with a reason per candidate. Always reviewed before approval. |
| **Emails** | Approval queues one email per student in MongoDB, sent by a Nodemailer worker with retries and backoff. |
| **Interviews** | Conflict-free slot suggestions, conflicts re-checked on confirm. |
| **Sign-offs and appeals** | Approve or decline skill sign-offs and eligibility appeals. |
| **Cohort and analytics** | Heatmap by branch and batch, recruiter demand against verified students, training sessions with before/after results. |
| **Reports** | College-level placement reports. |
| **Audit** | Hash-chained audit log, plus a `Decision` row for every application. |

## Workflow

```mermaid
flowchart LR
    subgraph S[Student]
        A[Register / sign in] --> B[7-step onboarding]
        B --> C[Skill profile<br/>Claimed / Project-backed]
        C --> D[Practice, skill tests,<br/>mock interview]
        C --> E[AI roadmap<br/>and target companies]
        D --> F[View drives<br/>and eligibility]
        E --> F
        F --> G[Apply]
        G --> L[See interview slot]
    end
    subgraph O[Placement Officer]
        H[Confirm CGPA,<br/>backlogs, skills] --> F
        I[Paste JD -> AI suggests skills<br/>-> review -> publish drive] --> F
        G --> J[Shortlist proposal<br/>review -> approve]
        J --> K[Emails queued<br/>+ interview slots confirmed]
        K --> L
    end
    D -. verified skill .-> C
    H -. officer confirmation .-> C
```

1. **Sign in.** A Better Auth session cookie (8 h). Every request runs inside the user's college.
2. **Onboard.** Each wizard step saves on its own; students resume at the first missing step.
3. **Build evidence.** GitHub repos, assessments, skill tests and officer confirmations move a skill up a tier.
4. **Publish drives.** The JD is parsed by AI as a suggestion only; the officer edits and publishes.
5. **Check eligibility and apply.** Published rules plus officer-confirmed academics decide the result. Each application records a `Decision` and an audit entry.
6. **Shortlist and interview.** Propose, review, approve, queue emails, suggest slots, confirm.

## Architecture

npm workspaces monorepo.

```
packages/shared   Pure TypeScript domain logic: skill status, eligibility, shortlist,
                  slots, resume extraction, roadmap template, interview state machine, zod schemas
apps/api          Express + Mongoose: tenant plugin, modules/*, AI gateway (src/ai), interview WebSocket
apps/web          Next.js 14 App Router UI: wizard, student pages, officer pages, 3D interviewer
docs/             AI Mock Interview deep-dive
```

| Layer | Technology |
| --- | --- |
| Web | Next.js 14, Tailwind, React Query, Radix, React Three Fiber, Monaco |
| API | Express 4, Mongoose 8, Better Auth, Nodemailer, WebSocket |
| AI | NVIDIA NIM through the OpenAI SDK, with cache and offline fallback; NVIDIA Riva for speech |
| Code execution | External Piston / Judge0 sandbox |
| Data | MongoDB (Atlas or local), GridFS for optional interview audio |
| Quality | Vitest, `mongodb-memory-server`, ESLint, Prettier |

Decision logic lives in `packages/shared`, not in route handlers. See [ARCHITECTURE.md](ARCHITECTURE.md) and [DECISIONS.md](DECISIONS.md) for details.

## Quick start

**Prerequisites:** Node 20+, npm 10+, and MongoDB (Atlas cluster or local `mongod`). There is no Docker.

```powershell
npm install
Copy-Item .env.example .env   # then fill it in
npm run seed                  # idempotent demo data
npm run dev                   # API on :4000, web on :3000
```

No MongoDB handy? Run the API on a throw-away in-memory database, already seeded:

```powershell
npm run dev:local -w @praman/api
npm run dev -w @praman/web
```

**Demo logins** (password `demo1234`)

| Account | Role |
| --- | --- |
| `officer.a@demo.test` | Officer, college A |
| `officer.b@demo.test` | Officer, college B (for isolation checks) |
| `student.a@demo.test` | Brand-new student, walk through onboarding |

The seed fills each college with a synthetic cohort (120 students, officers, drives, applications, interviews, offers). `npm run seed -- --reset` is the only command that drops data.

### Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | API and web together |
| `npm test` | Vitest for api and shared |
| `npm run typecheck` | Shared, api and web |
| `npm run lint` / `npm run format` | ESLint / Prettier |
| `npm run build -w @praman/web` | Production web build |
| `npm run migrate:auth` | One-off, idempotent: legacy passwords and GitHub links into Better Auth |

Tests need no setup: `mongodb-memory-server` downloads `mongod` into `.cache/` on first run, and AI is forced to cache-only so no network is touched.

## Configuration

Copy `.env.example` to `.env` at the repo root.

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | Atlas string or `mongodb://127.0.0.1:27017/praman` |
| `JWT_SECRET` | Signs interview WebSocket tickets and public proof links |
| `BETTER_AUTH_SECRET` | Encrypts the stored GitHub token. Keep it stable in production; falls back to `JWT_SECRET` |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` / `BETTER_AUTH_URL` | Optional GitHub OAuth. Callback: `<BETTER_AUTH_URL>/api/auth/callback/github` |
| `NVIDIA_API_KEY` / `NVIDIA_MODEL` | Optional. Without a key, labelled offline templates are used |
| `AI_CACHE_ONLY` | `true` = never call NVIDIA |
| `WEB_ORIGIN` / `API_PORT` | `http://localhost:3000` / `4000` |

SMTP settings enable email (without them the API answers `503 email_not_configured`). A Piston/Judge0 URL enables mock-interview Round 2 (without it Round 2 shows a not-configured state and can be skipped).

## Rules the code enforces

All of these are covered by tests.

1. **Skill tiers are computed, never stored.** *Claimed*, *Project-backed* (a validated GitHub repo or transcript-verified mock evidence) and *Verified* (passed skill test, stack assessment, drive qualifier, or officer confirmation). Proofs last a year; an expired skill counts as Claimed until renewed.
2. **GitHub is never auto-selected.** Ownership and `fork === false` are validated server-side for the picker, direct `owner/repo` and any GitHub link typed into a project.
3. **Eligibility uses published rules and officer-confirmed academics only.** Must-have skills are matched by tier weight (verified 1.0, project-backed 0.7, claimed 0.25, missing 0): 80%+ with no missing must-have is *Auto-shortlisted*, 60%+ is *Borderline*, otherwise *Below threshold*. A student can appeal a failed CGPA, backlog or branch rule (never a skill gap); only an accepted appeal lifts that gate, for that one drive, and it is audited.
4. **College isolation.** `tenantPlugin` filters every query and throws if no tenant context exists.
5. **AI is advisory.** Output is untrusted, zod-validated, and never decides eligibility, a tier or a shortlist bucket.
6. **Shortlists are reviewed first.** Confirming queues one email per student (unique per college, drive, student and template) before the officer gets a `202`. Delivery is at-least-once.
7. **Sign-offs are officer decisions.** An approval is a normal officer confirmation. There is no mentor role.
8. **Planning views are privacy-aware.** Groups under 3 students are never shown as percentages; training results are labelled as a change, not a cause.
9. **Proof links are controlled.** A public link shows only the verified skills the student picked, and turning links off stops every earlier link.

## Documentation

| File | Contents |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Modules, data flow, security properties |
| [DECISIONS.md](DECISIONS.md) | Why things are built the way they are |
| [docs/AI_MOCK_INTERVIEW.md](docs/AI_MOCK_INTERVIEW.md) | Mock interview deep-dive |
| [CLAUDE.md](CLAUDE.md) | Contributor and agent guide |

## Existing data

Compatible with older databases: old students open the wizard at their first missing step, and earlier skills carry over as Claimed. Mentor and recruiter accounts remain in the database but cannot sign in. Databases from before Better Auth need `npm run migrate:auth` once; everyone signs in again, and students press **Connect GitHub** again before repositories can be listed.
