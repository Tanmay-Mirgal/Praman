# Praman: Architecture

Two roles, one flow: **a student builds a profile once, gets a roadmap from their own work, and sees which campus drives they qualify for; the Placement Officer runs drives, shortlists and interviews.**
(The previous version of this document described the mentor/recruiter/viva product, which has been removed.)

## Layout

```
packages/shared/src
  types.ts        roles, skill statuses, onboarding steps, stages
  skills.ts       catalog, alias matching, skillStatus() (Self-declared / Evidence linked / Verified)
  eligibility.ts  evaluateEligibility(): published rules only, "Needs confirmation" for missing records
  shortlist.ts    proposeShortlist(): ranked, with a reason per candidate
  slots.ts        freeSlots()/overlaps(): interview slot maths
  resume.ts       extractFromResume(): deterministic suggestions from PDF text
  roadmap.ts      evidence ledger, fingerprint, buildTemplateRoadmap() (offline template)
  aimock.ts       mock interview state machine, validators, scoring
  skillTiers.ts   tiers and the evidence ledger; skillExpiry.ts one-year proof expiry
  matching.ts     weighted drive match; companyFit.ts company ranking and gap breakdown
  signoff.ts, appeals.ts, interventions.ts, roadmapProof.ts, interviewSignals.ts   small state machines and rules
  cohort.ts, demand.ts   heatmap, demand alignment, weekly trend
  bundles.ts, jd.ts, emailQueue.ts, academics.ts   stack assessments, JD parsing, queue rules, academic rules
apps/api/src
  db/models       User, Profile, ResumeFile, Roadmap, Drive, Application, InterviewSlot, Decision,
                  MockQuestion/Attempt, AuditLog, Skill, TargetRole, LlmCache, Tenant
  modules/auth    Better Auth setup, login, student registration, GitHub OAuth (sign in or connect)
  modules/profile wizard endpoints, resume upload/serve, suggestions
  modules/github  repo picker (metadata), validated selection, removal
  modules/roadmap generate/save/update, milestone completion, drive-demand counts
  modules/drives  student eligibility + apply; officer drives, shortlist, interview slots
  modules/officer dashboard, students, academic confirmation, skill confirmation
  modules/assessments, skilltests   stack/qualifier assessments, single-skill tests; modules/jd   JD parsing
  modules/email   persistent Nodemailer queue (EmailBatch/EmailJob), worker, templates
  modules/signoff, appeals, targets, cohort, interventions, share   officer sign-offs, appeals, target companies, cohort views, training sessions, public proof links
  modules/aimock  AI Mock Interview (sessions, aptitude, coding sandbox, real-time interview, reports); modules/privacy export/erase; modules/consent
  ai/             nvidia.ts gateway (cache, live, labelled offline fallback), prompts, fixtures
apps/web/src/app
  login, onboarding (7 steps), p/[token], student/{page,skills,targets,roadmap,practice,drives,badges,privacy}, officer/{page,drives,students,signoffs,cohort}
apps/web/src/features   feature code (components, hooks, services, schemas); app pages are thin wrappers
```

## Data flow

1. **Sign in / register** → a Better Auth session cookie (httpOnly, 8 h); `requireAuth` loads the Praman user from the session and runs the request inside that user's `tenantId` via `AsyncLocalStorage`, and the Mongoose `tenantPlugin` filters every read and write.
2. **Wizard** → `GET /api/me/profile` returns the saved profile plus `onboarding.step`. Each step saves through its own endpoint and records the step in `Profile.stepsDone`.
3. **Roadmap** → `POST /api/me/roadmap/generate` builds an evidence ledger from the saved profile, asks the model (or the offline template), validates the JSON with zod, keeps only ledger ids and stores the result. `GET /api/me/roadmap` returns it with `updateAvailable` when the profile fingerprint changed.
4. **Drives** → the officer pastes a JD, `POST /api/drives/analyze` suggests skills (nothing saved), the officer edits and publishes. `GET /api/me/drives` evaluates each published drive for the student; `POST /api/me/applications` records a `Decision` and an `Application`.
5. **Shortlist and interviews** → propose (read-only) → approve → suggest slots → confirm (conflicts re-checked) → students read `GET /api/me/interviews`.

## Security properties

- Roles: `requireRole("student" | "officer")` per router; students cannot reach `/api/officer/*` or officer drive actions.
- College isolation: tenant plugin; officers of another college receive 404 for students, drives and resumes.
- Resume PDFs are stored in Mongo and only streamed to the owner or same-college officers with `Cache-Control: private, no-store`.
- GitHub token: stored encrypted in Better Auth's `ba_account` row (`BETTER_AUTH_SECRET`), never sent to the browser; revoked consent deletes repository analysis and the GitHub link, and privacy erase deletes every session and account row.
- AI output is untrusted: zod-validated, evidence ids filtered to the student's own ledger, never used for eligibility or verification.
