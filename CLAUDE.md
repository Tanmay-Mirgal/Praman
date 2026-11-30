# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Praman is a campus-placement MVP with exactly two roles: `student` (7-step onboarding wizard, evidence-based skill profile, AI roadmap, drive eligibility, practice assessments, AI Mock Interview) and `officer` (publishes drives from a pasted JD, confirms academic records/skills, approves shortlists, schedules interviews). Old `mentor`/`recruiter` rows still exist in Mongo but cannot sign in. See `README.md` (rules the code enforces), `DECISIONS.md` (why), `docs/AI_MOCK_INTERVIEW.md` (mock interview deep-dive). `ARCHITECTURE.md` was refreshed on 2026-11-30 and lists the newer modules (assessments, email, signoff, appeals, targets, cohort, interventions).

## Commands

npm workspaces monorepo (`packages/shared`, `apps/api`, `apps/web`); run everything from the repo root. Node 20+. Config comes from a repo-root `.env` (copy `.env.example`); there is no Docker.

```bash
npm run dev                 # API :4000 (tsx watch) + web :3000, via concurrently
npm run dev:local -w @praman/api   # API on a throw-away in-memory MongoDB, seeded, no Atlas needed (pair with `npm run dev -w @praman/web`)
npm run seed                # idempotent; `npm run seed -- --reset` is the only thing that drops data
npm run migrate:auth        # one-off, idempotent: legacy passwordHash / githubId -> Better Auth account rows
npm test                    # vitest for api + shared (web has no tests)
npm run typecheck           # shared, api, web
npm run lint                # eslint . (flat config at root, typescript-eslint recommended)
npm run format              # prettier --write .
npm run build -w @praman/web
```

Single test:

```bash
npm test -w @praman/api -- src/tests/drives.test.ts
npm test -w @praman/api -- -t "part of test name"
npm test -w @praman/shared -- src/resume.test.ts
AIMOCK_LIVE=1 PISTON_URL=... npm test -w @praman/api -- src/tests/aimock.live.test.ts   # hits real NVIDIA/Piston/Riva; excluded by default
```

API tests use `mongodb-memory-server` (downloads `mongod` into `.cache/` on first run), run in a single fork on purpose (parallel `mongod` starts race), and force `AI_CACHE_ONLY=true` with no `NVIDIA_API_KEY`. Tests inject fakes (`setChatFn`, `setOctokitFactory`, `setGithubTokenResolver`, executor fakes in `src/tests/aimockFakes.ts`) rather than touching the network; GitHub OAuth itself is faked by stubbing `fetch` (`src/tests/fakeGithub.ts`, `runGithubFlow`). Tests need `.cache/tmp` to exist (`mkdir -p .cache/tmp`). `DECISIONS.md`/docs mention one pre-existing failure in `roadmap.test.ts` ("a failing agent leaves the roadmap usable…"); re-check before assuming it is yours.

## Architecture

**`packages/shared`**: pure TypeScript (consumed as source: `main: src/index.ts`, Next uses `transpilePackages`). Holds all domain logic that both sides or tests need: `skillStatus()`, `evaluateEligibility()`, `proposeShortlist()`, `freeSlots()`, `extractFromResume()`, `buildTemplateRoadmap()`, the mock-interview state machine/validators/scoring (`aimock.ts`), and zod schemas. Put decision logic here, not in route handlers.

**`apps/api`** (Express 4, Mongoose 8, ESM run directly with `tsx`, which is a production dependency because Render skips devDependencies):
- `app.ts` wires routers; `index.ts` connects Mongo, listens, then attaches the interview WebSocket (`modules/aimock/ws.ts`) and starts the session sweeper. Better Auth only handles `GET /api/auth/callback/:provider` and is mounted before `express.json`; everything else under `/api/auth` is the hand-rolled `authRouter`.
- **Multi-tenancy is the central invariant.** Sessions are Better Auth's (cookie `praman.session_token`, 8h, no cookie cache); `requireAuth` resolves the session, loads the Praman user from `users` and takes `tenantId`/`role` from that document (never the cookie), then runs the rest of the request inside `runWithTenant` (`AsyncLocalStorage`, `db/context.ts`). `tenantPlugin` (`db/tenantPlugin.ts`) auto-filters every query/aggregate by tenant, stamps `tenantId` on create, and **throws if no tenant context exists**. Only `unscoped(query)` bypasses it (login/registration lookups, seed, and the cross-tenant session sweeper). Background jobs and scripts must wrap DB work in `runWithTenant(tenantIdOf(doc), …)`.
- Roles via `requireRole("student" | "officer")` per router. Errors are `AppError`s (`util/errors.ts`) rendered as `{ error: { code, message, details } }`.
- **AI gateway** (`ai/nvidia.ts`): the only way to call a model (NVIDIA NIM through the OpenAI SDK). `generateJson` = prompt hash → `LlmCache` → live call → zod validation → labelled offline template/fixture fallback. Model output is untrusted and must never decide eligibility or skill verification. `AI_CACHE_ONLY=true` or a missing key forces cache/template. The mock interview has its own LLM layer (`modules/aimock/llm.ts`) with per-task models (`NVIDIA_MODEL_FAST` / `_REASONING`).
- **Skill status is computed, not stored** (see also `skillTiers.ts`: tiers, evidence ledger and one-year expiry; an expired skill drops out of Verified everywhere): Self-declared / Evidence linked / Verified derived by `skillStatus()` from profile data each time. Verified requires a passed assessment (5+ items, 70%+, or the 80% per-skill test in `modules/skilltests`) or an officer confirmation (`Profile.confirmations`). Resume mentions, repo languages, and AI inference never verify.
- **Eligibility** uses published drive rules plus officer-confirmed academics only (`User.cgpa/backlogs`, not `selfCgpa/selfBacklogs`); each application writes a `Decision` row and `AuditLog` hash-chain entries (`modules/audit`).
- **Identity / GitHub**: Better Auth's `user` model is the `users` collection; `session`/`account`/`verification` are `ba_*`. Only `GET /api/auth/callback/:provider` is exposed from Better Auth; login/register/logout/me and `GET /api/auth/github[?connect=1]` are Praman routes calling `auth.api.*`. Credentials are bcrypt in a `ba_account` credential row (`identity.ts`). The GitHub token is stored encrypted in `ba_account` and read through `githubToken(req)` / `githubIdentity(req)` (`modules/github/token.ts`, injectable in tests). GitHub never creates users and never links officers; do not add `trustedProviders`. Every repo selection goes through `validateAndAnalyse` (re-fetch, ownership, `fork === false`) in `modules/github/service.ts`; Octokit is behind a factory so tests can inject a fake.
- **AI Mock Interview** (`modules/aimock/*`): 3 rounds (aptitude → machine coding → live voice interview) + report. Session state is a compare-and-set state machine (`transition` in `session.ts`; states defined in shared `aimock.ts`); generation/evaluation run as in-process background jobs (`runJob`) restarted by a once-a-minute sweeper in `lifecycle.ts`, so it is single-instance only. Code runs only in an external Piston/Judge0 sandbox (`executor.ts`; unset = Round 2 shows a not-configured state and can be skipped). The WebSocket goes straight from browser to API host (Vercel cannot proxy WS) and is authorised by a short-lived single-use ticket from the REST API plus an `Origin == WEB_ORIGIN` check. Speech is NVIDIA Riva over gRPC (`riva.ts`, protos in `proto/`); `avatar.ts` is the optional LiveAvatar adapter. Scores come from answer keys, executed tests and transcript-verified quotes; results are practice-only and never affect eligibility. Round 1 is generated in batches of 5 and Round 2 opens after its first validated challenge (background jobs append the rest, restarted by the sweeper); Round 3's conversation is the pure state machine in `packages/shared/src/interviewMachine.ts` (the server, not the model, decides follow-ups and the end); audio recording is opt-in, stored in GridFS (`recording.ts`) and uploaded by a browser singleton that outlives the room. Details in `docs/AI_MOCK_INTERVIEW.md`.
- Resume PDFs are stored in Mongo (`ResumeFile`) and streamed only to the owner or same-tenant officers; text extraction is `unpdf`.

**`apps/web`** (Next.js 14 App Router, Tailwind, React Query, Radix primitives, React Three Fiber for the 3D interviewer, Monaco for coding): all data goes through `lib/api.ts` (`api()` with `credentials: "include"`; response types are declared there). In dev it calls `http://localhost:4000/api` directly; in production it calls same-origin `/api`, which `next.config.mjs` rewrites to the API via `API_PROXY_TARGET` so the cookie stays first-party (Vercel web + Render API). The interview room uses `lib/interview/*` and the WS URL from the API (`AIMOCK_WS_PUBLIC_URL`). `@/` resolves to `apps/web/src`. Routes: `login`, `onboarding`, `student/*`, `officer/*`, public proof links at `p/[token]` (signed, 30-day tokens from `modules/share`). Mock interview code lives in `src/features/mock-interview/{components,hooks,services,schemas}`; `app/student/practice/**/page.tsx` are 5-line wrappers. Never import the `@praman/shared` index in browser code (it pulls `node:crypto`): deep-import the file, e.g. `@praman/shared/src/interviewMachine`.

## Gotchas

- Seed demo logins (password `demo1234`): `officer.a@demo.test`, `officer.b@demo.test` (two colleges, for isolation checks), `student.a@demo.test`.
- `npm run seed` fills each college with a demo cohort (120 synthetic students, 5 officers `officer.a@` / `officer.a2@`..`a5@` and `officer.b@`..`b5@`, drives, applications, interviews, sign-offs, offers); `-- --basic` seeds the small legacy set (tests use that). Three students per college with interviews ahead can sign in with `demo1234` (printed at the end of the seed); the first has an interview starting ~12 minutes after seeding, so re-run the seed just before a demo to show the Join button live.
- Missing credentials must surface as explicit states (`503 ai_not_configured` / `executor_not_configured`, labelled offline roadmap), never fake output.
- `.claude/launch.json` defines `api-local` and `web` preview servers for the Claude desktop app.
