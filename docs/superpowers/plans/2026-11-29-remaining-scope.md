# Remaining Scope Implementation Plan (expiry, sign-off, appeals, targets, cohort planning, demand)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close every `Partial` and `Missing` item from the 2026-11-29 codebase audit: proof expiry and refresh, officer sign-off requests, student appeals, per-skill audit trail, roadmap-to-proof, target-company fit, cohort heatmap, interventions with gain tracking, and industry-demand alignment.

**Architecture:** Pure rules (expiry, sign-off/appeal state machines, company fit, heatmap, gain, demand) live in `packages/shared` with Vitest tests. API adds tenant-scoped Mongoose models and thin routers that call those rules. Web adds `features/<domain>/{components,hooks,services,schemas}` with 5-line `app/**/page.tsx` wrappers. Everything is derived or human-decided; LLM output never grants eligibility or verification.

**Tech Stack:** TypeScript, Express 4, Mongoose 8 (tenantPlugin), Next.js 14, React Query, `@base-ui/react`, Vitest + mongodb-memory-server, NVIDIA NIM via `apps/api/src/modules/aimock/llm.ts` (`llmJson`).

**Spec:** The user brief of 2026-11-29 (audit + plan request); current-state facts are in the Audit appendix at the end of this file. Prior plans: `2026-11-29-skills-verification-shortlist-email.md`, `2026-11-29-mock-interview-overhaul.md`.

## Global Constraints

- AI provider: NVIDIA NIM only, through the existing `llm.ts` gateway. Model output is untrusted and never grants eligibility or skill verification; deterministic server rules decide.
- Email: Nodemailer over the existing persistent Mongo queue (`modules/email/*`): tenant-scoped, idempotent, retryable, `503 email_not_configured` when SMTP env vars are missing.
- Web: `app/**/page.tsx` are thin wrappers only; feature code in `apps/web/src/features/<domain>/{components,hooks,services,schemas}`; `@base-ui/react` primitives, existing `next/font/google` fonts, semantic theme tokens, `<EmptyState />` (`@/components/shared/EmptyState`) for every empty view. Never import the `@praman/shared` index in browser code; deep-import (`@praman/shared/src/<file>`).
- Zero regressions: keep every existing route, legacy documents (skills without timestamps, old sessions, mentor/recruiter rows) and Mock Interview behaviour. New fields are optional with safe defaults.
- Multi-tenancy: every new model uses `tenantPlugin`; every new route runs inside `requireAuth` + `requireRole`; every task ships a cross-tenant isolation test.
- Pure logic goes in `packages/shared` with unit tests; routes and queues get integration tests in `apps/api/src/tests`.
- Verification gate at the end of EVERY task (superpowers:verification-before-completion), run from repo root and read the output: `mkdir -p .cache/tmp && npm run typecheck && npm run lint && npm test && npm run build -w @praman/web`. Expected: all exit 0.
- Order below is highest-impact / fastest-to-demo first.

## Review Focus

1. A skill whose only evidence has no timestamp (legacy, GitHub, old mock) must not suddenly lose its status after the expiry rollout; expected: stays as before ("untimed").
2. Clock edges: proof exactly 365 days old, and a refresh made the same day as expiry; expected: expires after day 365 inclusive, refresh restores immediately.
3. A student appealing an academic rule must never gain eligibility by themselves; expected: only an officer's accepted appeal lifts the gate, once, for that drive.
4. Two pending sign-off requests for the same skill, or a decision on an already-decided request; expected: 409, no duplicate confirmation.
5. Heatmap with an empty batch, a branch with 1 student, or a college with no published drives; expected: `<EmptyState />` and no division by zero.

---

## File Structure

- Shared (new): `skillExpiry.ts`, `signoff.ts`, `appeals.ts`, `companyFit.ts`, `cohort.ts`, `interventions.ts`, `demand.ts` (+ `*.test.ts`); modified: `skillTiers.ts`, `matching.ts`, `types.ts`, `index.ts`.
- API models (new): `SignoffRequest`, `Appeal`, `Intervention`, `DemandSnapshot`; modified: `AuditLog` (+`subject`), `Profile` (project `linkedAt`), `Roadmap` (milestone `proof`).
- API modules (new): `modules/signoff/router.ts`, `modules/appeals/router.ts`, `modules/targets/router.ts`, `modules/cohort/{router,service}.ts`, `modules/interventions/router.ts`; modified: `profile/service.ts`, `profile/router.ts`, `officer/router.ts`, `drives/router.ts`, `roadmap/router.ts`, `audit/audit.ts`, `aimock/report.ts`.
- Web features (new): `signoff`, `appeals`, `targets`, `cohort`; modified: `skills`, `drives`, `roadmap`.

---

### Task 1: Proof expiry, refresh flow and per-skill audit subject

**Files:**
- Create: `packages/shared/src/skillExpiry.ts`, `packages/shared/src/skillExpiry.test.ts`
- Modify: `packages/shared/src/skillTiers.ts`, `packages/shared/src/types.ts`, `packages/shared/src/matching.ts`, `packages/shared/src/index.ts`, `apps/api/src/modules/audit/audit.ts`, `apps/api/src/db/models/AuditLog.ts`, `apps/api/src/db/models/Profile.ts`, `apps/api/src/modules/github/router.ts`, `apps/api/src/modules/profile/service.ts`, `apps/api/src/modules/profile/router.ts`, `apps/web/src/features/skills/components/{TierBadge,SkillInventory,SkillsHubScreen,ProofDrawer}.tsx`, `apps/web/src/features/skills/schemas/types.ts`
- Test: `apps/api/src/tests/expiry.test.ts`

**Interfaces:**
- Produces (shared): `PROOF_VALID_DAYS = 365`, `EXPIRING_SOON_DAYS = 30`; `type ProofState = "current" | "expiring" | "expired" | "untimed"`; `proofState(evidence: Evidence[], now: Date): { state: ProofState; expiresAt: string | null; lastVerifiedAt: string | null }`; `liveEvidence(evidence: Evidence[], now: Date): Evidence[]` (drops expired timed items); `Evidence` gains `expired?: boolean`; `skillTier(evidence, now?)` ignores expired items; `SkillStatus` gains `"expired"`.
- Produces (api): `append(actor, action, payload, subject?: string)` where `subject` is `skill:<normalised name>`; `GET /api/me/skills/refresh-plan` → `{ items: Array<{ skill: string; state: "expiring" | "expired"; expiresAt: string; route: { kind: "bundle" | "skill_test"; id: string } }> }`.

- [ ] **Step 1: Write failing shared tests** in `skillExpiry.test.ts`: `a verified skill 364 days old is current`, `365 days old is still valid, 366 is expired`, `within 30 days of expiry is expiring`, `evidence without verifiedAt is untimed and never expires`, `a newer passing test refreshes an expired skill`, `expired-only skill drops to claimed tier`, `expired skill weighs like claimed in match scoring` (assert `TIER_WEIGHT` use in `matching.ts`).
- [ ] **Step 2: Run** `npm test -w @praman/shared -- src/skillExpiry.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `skillExpiry.ts` and thread `now` through `skillTier`; keep default `now = new Date()` so existing callers and `eligibility.golden.ts` outputs are unchanged. Run shared suite. Expected: PASS including `skillTiers.test.ts`.
- [ ] **Step 4: Stamp timestamps going forward.** `Profile` project gets optional `linkedAt: Date` set in `github/router.ts` `POST /select`; `loadSkillViews`/`tierInputFor` in `profile/service.ts` pass `linkedAt` as `verifiedAt` for `github_project`, and mock evidence uses the AiMock session `completedAt`. Rows without these stay untimed (ruling: legacy never expires).
- [ ] **Step 5: Write failing API test** `expiry.test.ts`: `skill view exposes expiresAt and status expired after a year (rewind the Assessment.at)`, `refresh-plan lists the cheapest route`, `expiry writes an audit entry with subject skill:<name> once, not on every read`, `another college's student cannot read this plan`, `public proof link omits expired skills`. Run; expected FAIL.
- [ ] **Step 6: Implement** `AuditLog.subject` (optional, indexed `{tenantId, subject, seq}`), `append(..., subject?)` (hash payload unchanged for old rows), the `refresh-plan` route (`modules/profile/router.ts`), expiry fields in `buildProfileView`, and `share/router.ts` filtering via `liveEvidence`. Record the "became expired" audit entry lazily from the refresh-plan route, guarded by an existing-entry check.
- [ ] **Step 7: Web.** `TierBadge` gains an `expired` visual (semantic token, not colour alone); `SkillsHubScreen` shows a "Refresh proofs" panel from `refresh-plan` with `<EmptyState compact />` when none; `ProofDrawer` shows expiry date and last verified. Add hook `useRefreshPlan` in `features/skills/hooks/useSkillsHub.ts`.
- [ ] **Step 8: Verification gate** (see Global Constraints).
- [ ] **Step 9: Commit** `feat: proof expiry, refresh plan and per-skill audit subject`.

### Task 2: Officer sign-off requests (mentor path)

**Files:**
- Create: `packages/shared/src/signoff.ts`, `signoff.test.ts`, `apps/api/src/db/models/SignoffRequest.ts`, `apps/api/src/modules/signoff/router.ts`, `apps/web/src/features/signoff/{components/SignoffQueue.tsx,components/RequestSignoffButton.tsx,hooks/useSignoffs.ts,services/signoffApi.ts,schemas/types.ts}`, `apps/web/src/app/officer/signoffs/page.tsx`
- Modify: `apps/api/src/modules/officer/router.ts` (extract `confirmSkill(studentId, skill, officerId, note)` from `POST /students/:id/skills/confirm` and reuse), `apps/api/src/app.ts`, `apps/api/src/db/models/index.ts`, `apps/web/src/features/skills/components/ProofDrawer.tsx`, officer nav in `apps/web/src/app/officer/layout.tsx`
- Test: `apps/api/src/tests/signoff.test.ts`

**Interfaces:**
- Produces (shared): `type SignoffStatus = "pending" | "approved" | "declined" | "withdrawn"`; `nextSignoff(status: SignoffStatus, event: "approve" | "decline" | "withdraw"): SignoffStatus` (throws on any transition out of a non-pending status); `SIGNOFF_NOTE_MAX = 500`.
- Produces (api): `POST /api/me/signoffs {skill, note}` 201; `GET /api/me/signoffs`; `DELETE /api/me/signoffs/:id` (withdraw); `GET /api/officer/signoffs?status=pending`; `POST /api/officer/signoffs/:id/decide {decision: "approve"|"decline", note?}`. Approval calls `confirmSkill`, so the skill becomes `officer_confirmation` evidence (verified tier, expires per Task 1).

- [ ] **Step 1: Failing tests.** Shared: `pending can be approved, declined or withdrawn`, `decided requests cannot change`. API: `student requests sign-off for a skill they list`, `second pending request for the same skill is 409`, `officer approve creates a confirmation and an audit entry with subject skill:<name>`, `approve twice is 409 and adds one confirmation`, `decline keeps the skill unverified and stores the note`, `students cannot decide`, `college B officer cannot see or decide college A requests`.
- [ ] **Step 2: Run both, expect FAIL.** Implement `signoff.ts`, model (unique partial index on `{tenantId, studentId, skill}` where `status: "pending"`), router, `confirmSkill` extraction (old route behaviour and its tests unchanged). Expected after: PASS.
- [ ] **Step 3: Web.** `RequestSignoffButton` in `ProofDrawer` (skill must be listed; shows pending/declined state); officer `SignoffQueue` with approve/decline dialog and `<EmptyState title="No sign-off requests" />`; page is a 5-line wrapper.
- [ ] **Step 4: Verification gate. Step 5: Commit** `feat: officer sign-off requests`.

### Task 3: Student appeals for ineligible drives

**Files:**
- Create: `packages/shared/src/appeals.ts`, `appeals.test.ts`, `apps/api/src/db/models/Appeal.ts`, `apps/api/src/modules/appeals/router.ts`, `apps/web/src/features/appeals/{components/AppealDialog.tsx,components/AppealsPanel.tsx,hooks/useAppeals.ts,services/appealApi.ts,schemas/types.ts}`
- Modify: `apps/api/src/modules/drives/router.ts` (apply gate), `apps/api/src/modules/email/templates.ts` (new `appeal_decision` template), `apps/web/src/features/drives/components/{DriveCard,ApplicantsBoard,OfficerDriveDetailScreen}.tsx`, `apps/api/src/app.ts`
- Test: `apps/api/src/tests/appeals.test.ts`

**Interfaces:**
- Produces (shared): `appealableRules(result: EligibilityResult): Array<{ ruleId: string; message: string }>` (academic and record rules only: CGPA, backlogs, branch/year; skill gaps are NOT appealable, they use the qualifier); `canAppeal(drive: { status: string; deadline: string | Date | null }, now: Date): boolean`.
- Produces (api): `POST /api/me/drives/:id/appeals {ruleId, reason}`; `GET /api/me/appeals`; `DELETE /api/me/appeals/:id`; `GET /api/drives/:id/appeals`; `POST /api/appeals/:id/decide {decision: "accept"|"reject", note}`. The apply gate in `POST /me/applications` accepts a student with an accepted appeal for that drive and writes a `Decision` row marked `exception: appeal:<id>` plus audit entry.

- [ ] **Step 1: Failing tests.** Shared: `skill gaps are not appealable`, `no appeal after the deadline or on a closed drive`. API: `eligible student cannot appeal`, `ineligible student files one appeal per drive`, `apply is still not_eligible while the appeal is pending or rejected`, `accepted appeal allows exactly that drive and records the exception in Decision and AuditLog`, `reason is length-capped and stripped of HTML`, `other college cannot read or decide`, `accept and reject each enqueue one email job (idempotent on retry)` (use `fakeMail`; with SMTP unset the decision still succeeds and the notice is skipped, never 503 for the decision).
- [ ] **Step 2: Run, expect FAIL; implement; run, expect PASS.** Run `drives.test.ts` and `driveMatching.test.ts` to confirm the unchanged apply rules.
- [ ] **Step 3: Web.** `DriveCard` shows "Why not eligible" with the exact failed rule and an "Appeal" button only for appealable rules; officer sees an "Appeals" tab in `OfficerDriveDetailScreen` using `AppealsPanel` with `<EmptyState compact />`.
- [ ] **Step 4: Verification gate. Step 5: Commit** `feat: student appeals with officer decision`.

### Task 4: TPO shortlist and email: verification and hardening (feature is Done)

**Files:**
- Create: `apps/api/src/scripts/smtpCheck.ts`, `apps/api/src/tests/emailStatus.test.ts`
- Modify: `apps/api/src/modules/drives/router.ts` (applicants query), `apps/api/src/modules/email/mailer.ts` (dev `EMAIL_TRANSPORT=log` option), `.env.example`, `DECISIONS.md`
- Test: existing `shortlistApproval`, `emailQueue`, `emailWorker`

**Interfaces:**
- Produces: `npm run smtp:check -w @praman/api` sends one mail to `SMTP_USER` and prints the result; `EMAIL_TRANSPORT=log` writes messages to stdout instead of SMTP (never in production: refused when `NODE_ENV=production`).

- [ ] **Step 1: Failing tests.** `email status reports not_configured with 503 on confirm-with-mail`, `log transport is refused in production`, `applicants list issues a bounded number of queries for 50 applicants` (count queries via a mongoose debug counter).
- [ ] **Step 2: Implement** the batched profile/assessment load in the applicants route (kills the N+1), the log transport, and the smtp check script. Expected: PASS.
- [ ] **Step 3: Manual verification (needs the user's SMTP values in `.env`)**: run `smtp:check`, then confirm a shortlist in the browser and watch the Delivery panel reach "sent". Record the result in `DECISIONS.md`; if SMTP is not available, write "not verified against a real mailbox".
- [ ] **Step 4: Verification gate. Step 5: Commit** `chore: email delivery verification and applicants query batching`.

### Task 5: Best-fit target companies and explicit skill-gap view

**Files:**
- Create: `packages/shared/src/companyFit.ts`, `companyFit.test.ts`, `apps/api/src/modules/targets/router.ts`, `apps/web/src/features/targets/{components/TargetsScreen.tsx,components/CompanyFitCard.tsx,components/GapBreakdown.tsx,hooks/useTargets.ts,services/targetsApi.ts,schemas/types.ts}`, `apps/web/src/app/student/targets/page.tsx`
- Modify: `apps/api/src/app.ts`, student nav in `apps/web/src/app/student/layout.tsx`, `apps/web/src/features/skills/components/RoleReadinessHeader.tsx` (link)
- Test: `apps/api/src/tests/targets.test.ts`

**Interfaces:**
- Consumes: `matchFor(ctx, drive)` and `loadStudentContext(userId)` from `modules/drives/matching.ts`; `TIER_WEIGHT`, `skillTier` from shared.
- Produces (shared): `rankCompanies(matches: Array<{ company: string; driveId: string; score: number; bucket: string; skills: Array<{ skill: string; kind: "required"|"preferred"; tier: SkillTier | "missing" | "expired" }> }>): CompanyFit[]` (best drive per company, sorted by score then deadline); `gapBreakdown(skills): { verified: string[]; projectBacked: string[]; claimed: string[]; expired: string[]; missing: string[]; nextStep: string | null }`.
- Produces (api): `GET /api/me/targets` → `{ companies: CompanyFit[] }`.

- [ ] **Step 1: Failing tests.** Shared: `best drive per company wins`, `ties sort by earlier deadline`, `expired skills are listed apart from missing`, `no drives gives an empty list`. API: `targets uses the same scores as /me/drives for the same drive`, `closed drives are excluded`, `tenant isolation`.
- [ ] **Step 2: Implement, run, expect PASS.** The score comes only from `matchFor`; no second scoring path.
- [ ] **Step 3: Web.** Cards show fit score, bucket and `GapBreakdown` (verified vs required, with the one next action: take a bundle, qualifier or refresh). `<EmptyState>` when no drives. Use `frontend-design`/`impeccable` for the card layout; keep semantic tokens.
- [ ] **Step 4: Verification gate. Step 5: Commit** `feat: target companies with skill gap breakdown`.

### Task 6: Cohort skill-gap heatmap and industry-demand alignment

**Files:**
- Create: `packages/shared/src/cohort.ts`, `cohort.test.ts`, `demand.ts`, `demand.test.ts`, `apps/api/src/db/models/DemandSnapshot.ts`, `apps/api/src/modules/cohort/{router,service}.ts`, `apps/web/src/features/cohort/{components/Heatmap.tsx,components/DemandAlignment.tsx,components/CohortScreen.tsx,hooks/useCohort.ts,services/cohortApi.ts,schemas/types.ts}`, `apps/web/src/app/officer/cohort/page.tsx`
- Modify: `apps/api/src/modules/roadmap/router.ts` (`publishedDemand` moves to `modules/cohort/service.ts`, re-exported so imports keep working), `apps/api/src/modules/officer/router.ts` (readiness stays, loads in batch), `apps/api/src/app.ts`, officer nav
- Test: `apps/api/src/tests/cohort.test.ts`

**Interfaces:**
- Produces (shared): `buildHeatmap(rows: Array<{ branch: string; batch: number | null; skills: Record<string, SkillTier | "expired" | "missing"> }>, topSkills: string[]): { cells: Array<{ branch: string; batch: number | null; skill: string; students: number; verified: number; pct: number }>; minCell: 3 }` (cells under 3 students are marked `suppressed`, not shown as a percentage); `alignDemand(demand: Array<{ skill: string; drives: number }>, cohort: Array<{ skill: string; verified: number; students: number }>): Array<{ skill: string; demandRank: number; drives: number; verifiedPct: number; gap: number }>`; `trend(snapshots: Array<{ week: string; counts: Record<string, number> }>, skill: string): { delta: number; direction: "up" | "down" | "flat" }`.
- Produces (api): `GET /api/officer/cohort/heatmap?by=branch|batch`, `GET /api/officer/demand` (current demand, cohort comparison and trend), `DemandSnapshot` written weekly by the existing sweeper pattern (single-instance, tenant-wrapped) from published drives' required/preferred skills. "Ingested recruiter JDs" means JDs the officer parsed or published in this college; no external market feed (see sign-off).

- [ ] **Step 1: Failing tests.** Shared: `cells under 3 students are suppressed`, `empty cohort returns no cells and no NaN`, `demand ranks by drives and gap is demand minus verified share`, `trend is flat with one snapshot`. API: `heatmap groups by branch and batch from User.branch and batchYear`, `expired skills count as not verified`, `snapshot job is idempotent per week and tenant`, `tenant isolation on heatmap and demand`.
- [ ] **Step 2: Implement, run, expect PASS.** Heatmap loads profiles in one batch query (no per-student await loop, fixing the existing readiness N+1).
- [ ] **Step 3: Web.** Heatmap as an accessible table (values shown as text, not colour only), toggle branch/batch, demand-vs-cohort bar list, `<EmptyState>` for no drives/students.
- [ ] **Step 4: Verification gate. Step 5: Commit** `feat: cohort heatmap and demand alignment`.

### Task 7: Preseason interventions and post-intervention gain tracking

**Files:**
- Create: `packages/shared/src/interventions.ts`, `interventions.test.ts`, `apps/api/src/db/models/Intervention.ts`, `apps/api/src/modules/interventions/router.ts`, `apps/web/src/features/cohort/components/{InterventionPlanner.tsx,GainReport.tsx}`, `apps/web/src/features/cohort/hooks/useInterventions.ts`
- Modify: `apps/api/src/app.ts`, `apps/web/src/features/cohort/components/CohortScreen.tsx`
- Test: `apps/api/src/tests/interventions.test.ts`

**Interfaces:**
- Consumes: `buildHeatmap`, `alignDemand` (Task 6), `skillTier` + expiry (Task 1).
- Produces (shared): `recommendInterventions(gaps: Array<{ skill: string; gap: number; unproven: string[]; upcomingDrives: number }>, max?: number): Array<{ skill: string; students: string[]; reason: string; priority: number }>` (rule based, no LLM); `measureGain(baseline: { verifiedIds: string[]; shortlisted: number; applied: number }, after: { verifiedIds: string[]; shortlisted: number; applied: number }): { verifiedLift: number; shortlistRateDelta: number | null }` (`null` when `applied` is 0 on either side).
- Produces (api): `GET /api/officer/interventions/recommendations`; `POST /api/officer/interventions {skill, studentIds, plannedFor}` (stores baseline snapshot); `POST /api/officer/interventions/:id/complete`; `GET /api/officer/interventions` with gain computed from current evidence and applications.

- [ ] **Step 1: Failing tests.** Shared: `recommendations sort by gap times upcoming drives`, `baseline excludes students already verified`, `shortlist delta is null without applications`, `gain counts only skills verified after the intervention date`. API: `creating stores a baseline`, `gain reflects a new bundle pass`, `students from another college are rejected`, `tenant isolation`.
- [ ] **Step 2: Implement, run, expect PASS.** Gain is correlation shown with its sample size; the UI states it is not proof of causation.
- [ ] **Step 3: Web** planner and gain report with `<EmptyState>`s.
- [ ] **Step 4: Verification gate. Step 5: Commit** `feat: preseason interventions and gain tracking`.

### Task 8: Roadmap generated from mock report and gaps; tasks create proof

**Files:**
- Create: `packages/shared/src/roadmapProof.ts`, `roadmapProof.test.ts`
- Modify: `apps/api/src/db/models/Roadmap.ts` (milestone `proof: { kind, refId, at }` optional), `apps/api/src/modules/roadmap/router.ts` (`buildRoadmapContext` adds `driveGaps` and `mock.weakTopics`; new `POST /me/roadmap/milestones/:id/proof`), `apps/api/src/modules/aimock/report.ts`, `packages/shared/src/skillTiers.ts` (new source `roadmap_project`), `apps/web/src/features/roadmap/*`, `apps/web/src/components/RoadmapMap.tsx`
- Test: `apps/api/src/tests/roadmapProof.test.ts`

**Interfaces:**
- Produces (shared): `EvidenceSource` gains `"roadmap_project"` (tier `project_backed` only); `milestoneProofRule(m: { skill: string }, repo: { fork: boolean; ownerIsStudent: boolean; detectedSkills: string[] }): { ok: boolean; reason: string }`; `prioritiseMilestones(gaps: string[], weakTopics: string[], existing: string[]): string[]`.
- Produces (api): `POST /api/me/roadmap/milestones/:id/proof {repoFullName}` runs `validateAndAnalyse` (re-fetch, ownership, non-fork) and, only if `milestoneProofRule` passes, stores proof and the skill becomes `project_backed`. Ticking a checkbox alone never creates proof. Verified tier still requires a test.

- [ ] **Step 1: Failing tests.** Shared: `fork or foreign repo gives no proof`, `repo missing the skill gives no proof`, `gaps and weak topics lead the milestone order`. API: `checkbox done leaves the skill claimed`, `valid repo submission makes it project_backed with evidence listed in the ledger`, `model output cannot set proof` (fake LLM returns a proof claim; ignored), `tenant isolation`, `old roadmaps without proof still load`, `regenerate keeps done milestones` (existing behaviour).
- [ ] **Step 2: Implement, run, expect PASS.** Use the fake Octokit factory from existing GitHub tests.
- [ ] **Step 3: Web:** milestone card "Submit your repo" flow; shows the weak topics and company gaps that created each task.
- [ ] **Step 4: Verification gate. Step 5: Commit** `feat: roadmap built from mock report and gaps, project proof from milestones`.

### Task 9: Mock Interview passive verification signals and live-integration checks

**Files:**
- Modify: `packages/shared/src/skillTiers.ts` (source `mock_interview`), `packages/shared/src/aimock.ts` (rule `interviewSkillSignals`), `apps/api/src/modules/profile/service.ts`, `apps/api/src/modules/aimock/report.ts`, `packages/shared/src/aimock.ts` (`LENGTHS.short.codingChallenges` stays 1; default length for new sessions becomes `standard`), `apps/web/src/features/mock-interview/components/NewInterview.tsx`
- Test: `packages/shared/src/interviewSignals.test.ts`, `apps/api/src/tests/mockSignals.test.ts`

**Interfaces:**
- Produces (shared): `interviewSkillSignals(evals: Array<{ competency: string; score: number; verifiedQuotes: number }>): Array<{ skill: string; tier: "project_backed" }>` (needs score at least 70 and at least 2 transcript-verified quotes; never `verified`).
- Produces: Round 3 can raise a skill to `project_backed` only; aptitude and executed-coding results already verify (unchanged).

- [ ] **Step 1: Failing tests.** `high score without verified quotes gives nothing`, `signal never reaches verified tier`, `old reports without verifiedQuotes still render`, `opt-out student's mock share is respected for officers` (existing `shareMockSummary`).
- [ ] **Step 2: Implement, run, expect PASS.**
- [ ] **Step 3: Live checks (needs keys; report honestly if absent):** `AIMOCK_LIVE=1 PISTON_URL=... npm test -w @praman/api -- src/tests/aimock.live.test.ts`; walk the room once in the browser with Riva configured and with chat fallback. Record results in `docs/AI_MOCK_INTERVIEW.md`.
- [ ] **Step 4: Verification gate. Step 5: Commit** `feat: interview-based project-backed signals`.

### Task 10: Per-skill audit trail UI, public proof link polish, docs

**Files:**
- Modify: `apps/api/src/modules/profile/router.ts` (`GET /me/skills/:name/history` reads `AuditLog` by `subject`), `apps/api/src/modules/share/router.ts` (token gains optional `skills` subset; link can be revoked via `Profile.shareRevokedAt`), `apps/web/src/features/skills/components/ProofDrawer.tsx` (history timeline), `apps/web/src/app/p/[token]/page.tsx`, `README.md`, `DECISIONS.md`, `CLAUDE.md`, `ARCHITECTURE.md`
- Test: `apps/api/src/tests/skillHistory.test.ts`, extend `share.test.ts`

**Interfaces:**
- Produces: `GET /api/me/skills/:name/history` → `{ events: Array<{ at: string; action: string; label: string }> }` (labels mapped from audit actions; no raw payload or other users' data).

- [ ] **Step 1: Failing tests.** `history lists test pass, sign-off, expiry and refresh in order`, `no events from other students or colleges`, `revoked share link returns 410`, `old tokens without skills still work`.
- [ ] **Step 2: Implement, run, expect PASS.** Then update docs and `ARCHITECTURE.md` (add `share`, `skilltests`, new modules).
- [ ] **Step 3: Verification gate. Step 4: Commit** `feat: per-skill history, revocable proof links, docs`.

---

## Self-review (against the brief)

Coverage: expiry/refresh T1; sign-off T2; appeals T3; shortlist/email verification T4; targets and gap T5; heatmap + demand T6; interventions and gain T7; roadmap from report and proof T8; mock passive verification and live checks T9; skill audit log and public link T10; tenant isolation is a step in every task. Types: `proofState`/`liveEvidence` (T1) are consumed by T5-T7 as named. Proportion: each task states signatures and test names, bodies are left to the implementer.

## Audit appendix (state at commit 5d05b88, branch `feat/skills-shortlist-email`)

See the chat summary of Phase 1 for the master table; key code anchors: `packages/shared/src/skillTiers.ts` (tiers, evidence), `apps/api/src/modules/officer/router.ts` (confirmations, readiness), `apps/api/src/modules/roadmap/router.ts` (`publishedDemand`, milestones), `apps/api/src/modules/drives/{router,matching}.ts`, `apps/api/src/modules/email/*`, `apps/api/src/modules/share/router.ts`.
