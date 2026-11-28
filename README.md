# Praman

Verified skill proof for college placements. Every skill sits on an evidence ladder
(`claimed -> evidence_linked -> verified -> expired`); every eligibility decision is explainable,
replayable and appealable. Hackathon MVP. **No Docker anywhere.**

> Synthetic data. Fairness numbers are illustrative.

## Hard rules (enforced in code, covered by tests)

1. A skill can never be `verified` without >=1 evidence row **or** a mentor attestation, **and** an approved check (`apps/api/src/modules/skills/stateMachine.ts`).
2. A failed viva never lowers any state; the skill stays `evidence_linked` and the student can retry.
3. We do **not** detect AI-generated code. We test understanding of the student's own repo.
4. AI is used only for viva questions and grading, JD -> skills extraction, mock-interview questions and grading, and extracting proposed dates from company replies. Never for eligibility, state transitions, impact ratios, predictions or the audit chain. Every AI call is written to the audit log as `agent.action`.

## Prerequisites

- Node 20+ (built on Node 22) and npm 10+
- MongoDB: a free **MongoDB Atlas** cluster, or a locally installed `mongod`
- Tests need no database setup: `mongodb-memory-server` downloads a `mongod` binary on first run (~300 MB; it is cached in `.cache/` inside the repo).

## Setup

```powershell
npm install
Copy-Item .env.example .env   # then fill it in
```

| Variable | Notes |
| --- | --- |
| `MONGODB_URI` | Atlas connection string, or `mongodb://127.0.0.1:27017/praman` |
| `JWT_SECRET` | any long random string (also derives the key that encrypts the GitHub token claim) |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | from your GitHub OAuth app (below) |
| `GITHUB_CALLBACK_URL` | `http://localhost:4000/api/auth/github/callback` |
| `NVIDIA_API_KEY` / `NVIDIA_MODEL` | see below |
| `WEB_ORIGIN` / `API_PORT` | `http://localhost:3000` / `4000` |
| `AI_CACHE_ONLY` | `true` = never call NVIDIA; use `LlmCache` + deterministic fixtures (demo safety) |
| `VIVA_RETRY_MINUTES` | retry cooldown after a failed viva (default 60; use `0` to demo retries) |

### GitHub OAuth app

1. GitHub -> Settings -> Developer settings -> OAuth Apps -> **New OAuth App**.
2. Homepage URL: `http://localhost:3000`. Authorization callback URL: `http://localhost:4000/api/auth/github/callback`.
3. Copy the Client ID, generate a Client secret, put both in `.env`.
4. No scopes are requested: Praman only reads **public** data.

### NVIDIA NIM key

Create a key at <https://build.nvidia.com>, put it in `NVIDIA_API_KEY`. Default model is
`meta/llama-3.3-70b-instruct`; verify the id exists on build.nvidia.com and change `NVIDIA_MODEL` if not.
Temperature is 0 and all output is validated with zod (one retry, then a clear error).

## Run

```powershell
npm run seed          # idempotent; add `-- --reset` to drop and reseed
npm run dev           # API on :4000 and web on :3000
npm test              # vitest (api + shared); no network
npm run typecheck
npm run lint
```

Staff accounts (password `demo1234`):

| Tenant | Officer | Mentor | Recruiter |
| --- | --- | --- | --- |
| Demo College A | `officer.a@demo.test` | `mentor.a@demo.test` | `recruiter.a@demo.test` |
| Demo College B | `officer.b@demo.test` | `mentor.b@demo.test` | `recruiter.b@demo.test` |

Students log in with GitHub; the first GitHub login creates a student in Demo College A.

## Demo script

1. Log in with GitHub as the demo student -> tick consent -> **Import my repos**. Skills become `evidence_linked` with commit links.
2. A forked repo (0 commits authored by you) is rejected: "Rejected: 0 commits authored by you."
3. Click **Defend your repo** on a skill -> 5 code-grounded questions -> answer -> grades show quoted lines -> `passed_pending_review`.
4. Log in as mentor/officer -> **Approvals** -> approve -> the skill is `verified` (green) and appears in the resume PDF.
5. Officer -> **Rules**: edit CGPA/skill rule -> **Simulate** (flips + impact ratios, red flag < 0.8) -> **Publish** v2.
6. Student -> **Drives**: "Not eligible: <failed rule>, rule v2" -> **Appeal** -> officer upholds in **Appeals** -> decision updated, original preserved.
7. Officer -> **Audit**: **Verify chain** = valid -> **Tamper (demo)** -> Verify = broken at seq N.
8. Officer dashboard heatmap; paste a JD in **JD profiler** and approve the extraction; recruiter searches a verified skill and sees evidence.
9. Log in as `officer.b@demo.test`: tenant A data is not visible anywhere.

10. Student -> **Apply** to a drive (only when eligible); officer -> **Drives** -> pipeline board: shortlist, interview, offer (CTC), joined. Recruiters leave feedback.
11. Officer overview shows placement rate, verified-skill coverage, gap closure, shortlist-to-offer, time-to-shortlist and recruiter engagement. **Reports** exports the NAAC/NIRF style PDF and Excel. **Drives** exports a `.ics` calendar file.
12. Student -> **Mock drive**: 30 aptitude questions (different for every student), a coding round that runs in a browser worker, and an AI interview. The report lists where marks were lost and feeds the **Skill gap** learning path. Officer -> **Mock drive**: bank, averages, weak topics, retake improvement; AI interview questions appear in **Approvals** for review.
13. Officer -> **At-risk forecast**: batch placement estimate and students who may need support (CGPA, backlogs, verified coverage, mock score, evidence confidence; never gender or category). Send to **Approvals**; confirming assigns a mentor and gives the student a support plan. Nothing is shown to the student before that.
14. A language GitHub reports without authored files becomes **Observed**. Linked skills show an evidence confidence breakdown and neutral "needs a closer look" prompts for unusual commit patterns; these never block verification.
15. Officer -> **Company mail**: queue a simulated campaign, paste a company reply with a date, approve the slot in **Approvals** to create the drive (clashes are refused).
16. Student -> verified skill -> **Create public proof**: a signed `/verify/<id>` page anyone can open (no login), plus QR codes on the resume PDF. **Privacy** has purposes, a full data export and account erasure.

Set `AI_CACHE_ONLY=true` to run the whole script without NVIDIA (deterministic fixtures stand in for the model).

## Layout

```
packages/shared   zod schemas, pure rules evaluator, fairness maths, canonical hash
apps/api          Express + Mongoose (tenant plugin, audit chain, modules/*), NVIDIA gateway in src/ai
apps/web          Next.js App Router UI (no API routes), Tailwind, TanStack Query
```

See `DECISIONS.md` for choices made where the spec was ambiguous.
