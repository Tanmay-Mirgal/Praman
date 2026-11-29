# AI Mock Interview Overhaul Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Run `superpowers:verification-before-completion` at the end of every task, before its commit.

**Goal:** Make the 3-round mock interview start fast (Round 1 in batches, Round 2 as an instant shell), give Round 3 a deterministic question loop with a chat fallback and a guaranteed clean exit, restrict voices to male ones, and persist structured reports, transcripts, optional audio and a history dashboard.

**Architecture:** Decision logic goes into `packages/shared` as pure, tested functions (interview state machine, verdict mapping, voices). The API keeps its existing module (`apps/api/src/modules/aimock`) and its compare-and-set session states; generation becomes progressive (a round opens after its first batch/challenge, a background job appends the rest). All web code moves, verbatim first, into `apps/web/src/features/mock-interview/{components,hooks,services,schemas}`, leaving `app/**/page.tsx` as thin wrappers.

**Tech Stack:** Next.js 14 App Router, `@base-ui/react` ^1.9 (the installed package, not `@base-ui-components/react`), Tailwind, React Query, Monaco, React Three Fiber; Express 4 + Mongoose 8; OpenAI SDK pointed at NVIDIA NIM; zod 3.25; vitest + mongodb-memory-server.

**Spec:** the task brief pasted into the session on 2026-11-29 (Tasks 1-6 of that brief map to Tasks 2-12 below). Read `docs/AI_MOCK_INTERVIEW.md` and `CLAUDE.md` first.

## Audit findings that change the brief (read before approving)

| Brief says | Code actually does | Plan consequence |
|---|---|---|
| Round 1 fetches 20 questions in one call | `generateAptitude` already runs one call per category in parallel (6 calls), validates each question, then a blinded second solve; the student waits for the **whole** deck (12-40 s, up to 3 rounds) | Keep the validators and blinded solve. Change to batches of 5, open the round after batch 1. |
| Round 2 blocks 5 min | `generateCoding` makes challenges **sequentially**, up to 3 attempts each, each attempt up to 2 LLM calls of 90 s, plus sandbox validation; the page shows a full-page `<Loader>` | Hedge challenge 1, open after it validates, render the workspace shell at once. |
| Round 3 loops "end session" | No server rule stops the model setting `meta.end:true`; `timeUp` cue tells it to end; there is no stage machine | Reproduce first (Task 7 Step 1), then make `end` honoured only in `WRAPPING_UP`. Root cause is **unconfirmed** until that test runs. |
| Add chat fallback | Typed input already exists but only appears when speech recognition is unavailable; the WS `turn` event already accepts text | Always-available chat panel; add `chat` source + transcript echo. |
| Remove female voices | Personas Priya Nair (voice `Aria`) and Meera Iyer (`Mia.Calm`) are female | Keep persona ids (old sessions resolve), re-cast both as male, map to verified male Magpie voices. |
| Upgrade 3D avatar, add WebGL fallback | Already has ARKit blendshapes, audio-driven lip-sync, blink/breath/gaze, `webglAvailable()` and a `VoiceOnly` fallback | Task 10 is polish and measurement only, not a rebuild. |
| Store recordings | `docs/AI_MOCK_INTERVIEW.md` promises **no audio or video is stored** | Audio only, **opt-in with its own consent**, owner-only, deleted with the attempt. Video is out of scope. Needs your sign-off (see end). |
| History dashboard | `/student/practice/history` is a plain table; `GET /aimock/dashboard` already returns `stats`, `recent`, `trend` | Build the view on the existing endpoints. |
| Skills: ui-ux-pro-max, composition-patterns, nextjs-expert | Only `impeccable` and `frontend-design` are installed in this session | Do not install external skills without your OK; follow the same principles, apply `impeccable` to UI tasks. |

## Global Constraints

- AI provider: NVIDIA NIM only, through `apps/api/src/modules/aimock/llm.ts`. No other provider SDK.
- Web: `apps/web/src/app/**/page.tsx` contains routing and layout composition only. Feature code lives in `apps/web/src/features/mock-interview/{components,hooks,services,schemas}`.
- UI: components in `apps/web/src/components/ui` (Base UI primitives), fonts from `next/font/google` already set in `app/layout.tsx` (Plus Jakarta Sans, JetBrains Mono: do not add Inter/Arial), theme tokens from `globals.css`, `EmptyState` from `components/shared/EmptyState.tsx` for every empty list.
- Missing credentials surface as explicit states (`503 ai_not_configured`, `executor_not_configured`); never fake output.
- Model output is untrusted: never decides eligibility or skill verification; interview scores still come only from verified transcript quotes.
- Tenant isolation: every DB access runs inside `runWithTenant`; GridFS (not a Mongoose model) must be guarded by `ownSession` in the route.
- Session state changes only through `transition()` (compare-and-set). No new terminal states.
- Existing API contracts keep working: new response fields are additive; new request fields are optional.
- Web has no test runner. Pure logic therefore goes to `packages/shared` (vitest). Web code is verified by `npm run typecheck`, `npm run lint`, `npm run build -w @praman/web` and the browser pane.
- Commit per task. Commit messages end with the attribution line from the session's system reminder.

## Review Focus (inputs the brief implies but does not test)

1. Student submits Round 1 (or the timer fires) while later batches are still generating: the job must stop and append nothing after submit; score only delivered questions and say so ("12 of 20 delivered"). Pinned in Task 2.
2. NIM rejects `response_format`, returns fences, `<think>` blocks, empty content or a truncated object: gateway falls back or retries, never crashes the session. Pinned in Task 1.
3. Student types a chat answer while the interviewer is speaking, or the same chat id is replayed: TTS is interrupted, the answer is saved and evaluated exactly once. Pinned in Task 7.
4. End is clicked mid-speech with the mic muted, the WebSocket already dropped, or the REST end failing: devices are still released, the student still reaches the report, a second end is a no-op. Pinned in Task 8.
5. Sessions created before this change (persona `eng-manager`/`hr`, no `stage`, no `source`, no `recording`, no `generation`) still resume, show in history and render a report. Pinned in Tasks 2, 6, 7 and 11.

---

## File Structure

**Shared (`packages/shared/src/`)** create: `interviewMachine.ts` (+ `.test.ts`), `verdict.ts` (+ `.test.ts`), `voices.ts` (+ `.test.ts`); modify `aimock.ts` (personas, config schema, evaluation schema), `index.ts` (exports).

**API (`apps/api/src/modules/aimock/`)** create: `aptitudeBatches.ts`, `schemas.ts` (JSON Schemas for NIM structured output), `recording.ts`; modify: `llm.ts`, `aptitude.ts`, `coding.ts`, `lifecycle.ts`, `interview.ts`, `interviewer.ts`, `speech.ts`, `evaluation.ts`, `report.ts`, `router.ts`; models in `apps/api/src/db/models/AiMock.ts`.

**API tests (`apps/api/src/tests/`)** create: `aimockBatches.test.ts`, `aimockStructured.test.ts`, `aimockInterviewLoop.test.ts`, `aimockRecording.test.ts`; modify `aimockFakes.ts`, `aimock.test.ts`.

**Web (`apps/web/src/features/mock-interview/`)** moved (Task 0) then edited per task:
- `components/` ← `components/aimock/*` + the bodies of the `app/student/practice/**/page.tsx` files
- `hooks/` ← `lib/interview/useInterview.ts`, `useSession` from `lib/aimock.ts`
- `services/` ← `lib/interview/audio.ts`
- `schemas/types.ts` ← the types in `lib/aimock.ts`; `format.ts` ← `fmtClock`, `pct`, `errorText`

---

### Task 0: Baseline and verbatim move into `features/mock-interview`

**Files:**
- Create: the folder structure above.
- Modify: `apps/web/src/app/student/practice/**/page.tsx` (7 files), imports in files that use `@/lib/aimock`, `@/lib/interview/*`, `@/components/aimock/*` (find with `grep -rln "lib/aimock\|lib/interview\|components/aimock" apps/web/src`).
- Delete: `apps/web/src/lib/aimock.ts`, `apps/web/src/lib/interview/`, `apps/web/src/components/aimock/` after the move.

**Interfaces:**
- Produces: `@/features/mock-interview/schemas/types` (all types from old `lib/aimock.ts`), `.../format` (`fmtClock`, `pct`, `errorText`, `ROUND_TITLES`), `.../hooks/useSession` (`useSession`, `GENERATING`), `.../components/<Name>` with the same component names. Each `page.tsx` becomes `export default function Page() { return <XScreen /> }` (route params read inside the screen with `useParams`).

- [ ] **Step 1: Record the baseline.** Run `mkdir -p .cache/tmp && npm test 2>&1 | tail -40; npm run typecheck 2>&1 | tail -20; npm run lint 2>&1 | tail -20`. Write the pass/fail counts and the known `roadmap.test.ts` failure into your working notes; every later task is compared against this.
- [ ] **Step 2: Move with `git mv`, no edits to bodies.** Move files per the File Structure list; split `lib/aimock.ts` into `schemas/types.ts`, `format.ts`, `hooks/useSession.ts`. For each practice page, move the whole component to `components/<Round>Screen.tsx` (`AptitudeScreen`, `CodingScreen`, `LobbyScreen`, `ReportScreen`, `PracticeHomeScreen`, `HistoryScreen`, `RoomScreen`, `SessionOverviewScreen`) and leave a 3-line page.
- [ ] **Step 3: Fix imports** (`grep` list above), then verify: `npm run typecheck && npm run lint && npm run build -w @praman/web`. Expected: all pass, same lint warning count as the baseline.
- [ ] **Step 4: Commit** `refactor(web): move mock interview into features/mock-interview, pages become wrappers`.

---

### Task 1: NIM structured-output gateway with retry and backoff

**Files:**
- Create: `apps/api/src/modules/aimock/schemas.ts`, `apps/api/src/tests/aimockStructured.test.ts`
- Modify: `apps/api/src/modules/aimock/llm.ts`, `apps/api/src/tests/aimockFakes.ts`

**Interfaces:**
- Produces in `llm.ts`:
  - `LlmRequest.jsonSchema?: { name: string; schema: Record<string, unknown> }`
  - `retryWithBackoff<T>(fn: (attempt: number) => Promise<T>, opts: { retries: number; baseMs: number; sleep?: (ms: number) => Promise<void> }): Promise<T>` (delays `baseMs * 2^attempt`).
  - `structuredMode(): "json_schema" | "nvext" | "prompt"` and `resetStructuredMode(): void` (tests).
  - `LlmJsonResult.structured: "json_schema" | "nvext" | "prompt"`.
- Produces in `schemas.ts`: `APTITUDE_BATCH_JSON_SCHEMA`, `INTERVIEW_EVAL_JSON_SCHEMA`, `ANSWER_CHECK_JSON_SCHEMA` (hand-written JSON Schema objects, `additionalProperties: false`).

- [ ] **Step 1: Write failing tests** in `aimockStructured.test.ts` using the existing `setLlmDriver` fake (extend `LlmDriver.complete` fakes in `aimockFakes.ts` to record the request body and optionally throw an `Error("400 response_format is not supported")`):
  - `sends response_format json_schema when a schema is supplied` (assert the fake saw `jsonSchema.name`).
  - `falls back to nvext then to prompt-only when the provider rejects the schema, and remembers the mode` (second call must not retry the rejected mode; `structuredMode()` becomes `"prompt"`).
  - `strips fences and think blocks before validation` (reply ``` ```json\n{...}\n``` ``` and `<think>x</think>{...}`).
  - `retryWithBackoff waits 500 then 1000 ms and gives up after 2 retries` (inject `sleep`, assert delays `[500, 1000]` and the thrown last error).
  - `a zod failure retries once with the error text, then throws ai_failed 502`.
- [ ] **Step 2: Run** `npm test -w @praman/api -- src/tests/aimockStructured.test.ts`. Expected: FAIL (`retryWithBackoff` undefined).
- [ ] **Step 3: Implement** in `llm.ts`: the live driver adds `response_format: { type: "json_schema", json_schema: { name, schema, strict: true } }` when `jsonSchema` is set; on a 400/422 whose message mentions `response_format`/`schema`/`guided` it retries once with `nvext: { guided_json: schema }`, then with neither, storing the working mode in a module variable. `llmJson` keeps its 2-attempt repair loop and always zod-validates; the existing `extractJson` already strips fences/think. Add `retryWithBackoff` and use it for transport errors (timeouts, 429, 5xx) only, not for zod failures.
- [ ] **Step 4: Hand-write the three JSON Schemas** to mirror `generatedQuestionSchema`, `interviewEvaluationSchema`, and the Task 7 answer check. Add test `json schemas list exactly the required keys of their zod schemas` (compare `required` arrays to the zod shape keys).
- [ ] **Step 5: Run** the file, then `npm test -w @praman/api`. Expected: PASS, and no change in the baseline failures.
- [ ] **Step 6: Probe the live provider once** (needs `NVIDIA_API_KEY`; skip and record "unverified" if the key is absent): a throwaway script in the scratchpad calling `llmJson` with the aptitude schema; record which `structuredMode()` the hosted model accepts in `docs/AI_MOCK_INTERVIEW.md` (Task 12).
- [ ] **Step 7: Commit** `feat(api): structured-output gateway for NVIDIA NIM with fallback and backoff`.

---

### Task 2: Round 1 backend: batches of 5, open after batch 1

**Files:**
- Create: `apps/api/src/modules/aimock/aptitudeBatches.ts`, `apps/api/src/tests/aimockBatches.test.ts`
- Modify: `apps/api/src/modules/aimock/aptitude.ts`, `lifecycle.ts`, `router.ts` (aptitude routes only), `apps/api/src/tests/aimock.test.ts` (Round 1 tests)

**Interfaces:**
- Produces:
  - `planAptitudeBatches(target: number, size?: number): Array<Array<{ category: string; n: number }>>` (default size 5; the sum over all batches per category is within ±1 of `PLAN` share; every batch has `size` entries except possibly the last).
  - `generateAptitudeBatch(session: SessionDoc, plan: Array<{ category: string; n: number }>, avoid: string[]): Promise<{ accepted: Array<GeneratedQuestion & { checked: boolean }>; rejected: RejectedQuestion[]; model: string; calls: number }>` — requests `n + 1` spare per batch, applies `generatedQuestionSchema`, `validateAptitudeQuestion`, duplicate check, then `verifyAnswers`; wraps the LLM call in `retryWithBackoff({ retries: 2, baseMs: 800 })` with `jsonSchema: APTITUDE_BATCH_JSON_SCHEMA`; returns at most `sum(n)` questions.
  - `appendAptitudeBatch(session: SessionDoc, items: Array<GeneratedQuestion & { checked: boolean }>): Promise<number>` — assigns `order` as `existingCount + i + 1`, shuffles within the batch only, inserts; returns the new total.
  - `runAptitudeGeneration(session: SessionDoc): Promise<void>` — batch 1 → `appendAptitudeBatch` → `transition(GENERATING_APTITUDE → APTITUDE_IN_PROGRESS)` setting `deadlineAt` and `rounds.aptitude.generation = { status: "generating", batchesDone: 1, batchesTotal, target }`; then batches 2..N **sequentially** (commit order = batch order, no `order` races); after each, re-read the session and stop if `state !== "APTITUDE_IN_PROGRESS"`; a batch failing after its retries is recorded in `generation.failedBatches` and skipped; final status `"ready"` or `"partial"` (accepted ≥ max(10, 80% target)) or, when batch 1 fails or the total is below that floor, `FAILED` through the existing handler.
  - `aptitudeView` gains `generation: { status, batchesDone, batchesTotal, target, loaded }` (additive).
- Consumes: Task 1's `retryWithBackoff`, `APTITUDE_BATCH_JSON_SCHEMA`.

- [ ] **Step 1: Write failing tests** (`aimockBatches.test.ts`, fake LLM + fake solver from `aimockFakes.ts`):
  - `planAptitudeBatches(20)` returns 4 batches of 5; `planAptitudeBatches(30)` 6; per-category totals within ±1 of the plan shares.
  - `opens the round after the first batch while later batches are still pending` (fake LLM blocks batch 2 on a promise; assert state is `APTITUDE_IN_PROGRESS`, `GET aptitude` returns 5 questions with `generation.status === "generating"`, `deadlineAt` set; then release and assert 20 questions with `status "ready"`, orders `1..20` unique and contiguous).
  - `retries only the failed batch twice with backoff and finishes partial` (batch 3 throws 3 times: expect 3 calls for batch 3, batches 1, 2, 4 called once; final `status "partial"`, 15 questions, session not FAILED).
  - `fails the session when batch 1 cannot be produced` (state `FAILED`, `failedFrom "GENERATING_APTITUDE"`, retry via `/resume` works).
  - Review Focus 1: `stops appending after submit` (submit while batch 2 is blocked; release it; question count stays 5 and the stored result's `total` is 5).
  - Review Focus 5: `an old session without generation info renders and submits` (create a session document without `rounds.aptitude.generation`, call `GET aptitude`, expect `generation.status === "ready"`).
  - Existing hygiene tests (key hidden, idempotent submit, timer auto-submit) still pass unchanged.
- [ ] **Step 2: Run** `npm test -w @praman/api -- src/tests/aimockBatches.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the functions above in `aptitudeBatches.ts` / `aptitude.ts`; `startAptitudeGeneration` in `lifecycle.ts` calls `runAptitudeGeneration`. Remove `generateAptitude`/`persistAptitude` only after `grep` shows no other caller. Keep the blinded `solveBlind` pass and all existing validators untouched.
- [ ] **Step 4: Sweeper rule** in `settleSession`: `APTITUDE_IN_PROGRESS` with `generation.status === "generating"` and `!jobRunning("gen-apt:"+id)` → restart `startAptitudeGeneration` resuming from `batchesDone` (idempotent: skip batches already persisted). Test: `restarts stranded batch generation after a restart-style reload`.
- [ ] **Step 5: Run** `npm test -w @praman/api`. Expected: PASS; only the baseline failure remains.
- [ ] **Step 6: Commit** `feat(api): aptitude questions generated in batches of 5, round opens after the first`.

---

### Task 3: Round 1 web: instant start, prefetch, smooth pagination

**Files:**
- Create: `features/mock-interview/hooks/useAptitudeDeck.ts`, `features/mock-interview/components/DeckProgress.tsx`
- Modify: `features/mock-interview/components/AptitudeScreen.tsx`, `schemas/types.ts`

**Interfaces:**
- Consumes: `GET /aimock/sessions/:id/aptitude` with `generation` from Task 2.
- Produces: `useAptitudeDeck(sessionId): { questions; responses; generation; loadedCount; expectedTotal; setAnswer(qid, selected): void; setMarked(qid, marked): void; isPreparing: boolean }` — polls every 2.5 s while `generation.status === "generating"`, stops otherwise; answers are saved optimistically (`PUT .../answers/:qid`) with rollback and a toast on failure.

- [ ] **Step 1: Implement the hook** by lifting the data and answer-saving code out of `AptitudeScreen` unchanged, adding the polling and `isPreparing` (true when the student is on the last loaded question and more are expected).
- [ ] **Step 2: Update the screen.** Question N of `expectedTotal`; the palette shows not-yet-loaded numbers as disabled skeleton chips; when `isPreparing`, Next becomes a disabled "Preparing next questions..." button with `aria-live="polite"`; Submit stays enabled and its confirm dialog states "N of M questions loaded" when fewer than expected. The full-page `<Loader>` is shown only while `state === "GENERATING_APTITUDE"` (first batch, expected 5-10 s) with an honest message.
- [ ] **Step 3: Verify.** `npm run typecheck && npm run lint`. Then run `npm run dev:local -w @praman/api` and `npm run dev -w @praman/web` (via `preview_start` entries `api-local`, `web`), log in as `aarav.demo@demo.test`, start a Short attempt, and confirm in the browser pane: round opens after the first batch, question count grows, no console errors (`read_console_messages`), answering and navigating never blocks. Record screenshots. If `NVIDIA_API_KEY` is missing locally, record "live generation unverified" and stop at the configured-state banner.
- [ ] **Step 4: Commit** `feat(web): aptitude round starts after first batch and prefetches the rest`.

---

### Task 4: Shared verdicts

**Files:**
- Create: `packages/shared/src/verdict.ts`, `packages/shared/src/verdict.test.ts`
- Modify: `packages/shared/src/index.ts`

**Interfaces:**
- Produces: `type Verdict = "Accepted" | "Wrong Answer" | "Time Limit Exceeded" | "Runtime Error" | "Compilation Error" | "Memory Limit Exceeded"`; `verdictOf(compile: { ok: boolean }, results: Array<{ passed: boolean; status: string }>): Verdict`. (`Memory Limit Exceeded` is a sixth value because the executor already reports `memory_limit`; the brief's five are all present.)

- [ ] **Step 1: Failing tests:** `compile failure wins over everything` → `"Compilation Error"`; `all passed → Accepted`; `first failing test decides: timeout → Time Limit Exceeded, runtime_error|output_limit|internal_error → Runtime Error, memory_limit → Memory Limit Exceeded, status ok but passed false → Wrong Answer`; `empty results with ok compile → Wrong Answer` (never "Accepted" on zero tests).
- [ ] **Step 2: Run** `npm test -w @praman/shared -- src/verdict.test.ts` → FAIL. **Step 3: Implement** (scan results in order). **Step 4: Run** → PASS. **Step 5: Commit** `feat(shared): LeetCode-style verdict from executed test results`.

---

### Task 5: Round 2 backend: progressive, hedged generation and verdicts

**Files:**
- Modify: `apps/api/src/modules/aimock/coding.ts`, `lifecycle.ts`, `router.ts` (coding routes), `apps/api/src/tests/aimock.test.ts` (Round 2 tests), `aimockFakes.ts`

**Interfaces:**
- Produces:
  - `generateCoding(session, ctx)` now: generate challenge 1 with `hedged(2)` = two concurrent `generateOne` attempts, first validated wins and the other is aborted (`AbortSignal` through `llmJson`'s `signal`); per-call `timeoutMs: 60_000`; max 2 attempts per challenge (was 3); insert challenge 1, `transition(GENERATING_CODING_TEST → CODING_IN_PROGRESS)` with `deadlineAt`; then challenges 2..N sequentially, appended with `order`; `rounds.coding.generation = { status: "generating" | "ready" | "partial", challengesDone, challengesTotal }`. A later challenge failing leaves status `"partial"`; only challenge 1 failing → `FAILED`.
  - `codingView` adds `generation`; `RunOutcome` and `submissionView` add `verdict: Verdict` via `verdictOf` (Task 4). Hidden-test results still expose only pass/fail, status and time; the verdict text for a hidden failure carries no input/expected.
  - Run results for public tests include `expected` (it is already in `publicTests`) and `actual` (the truncated `stdout`) so the UI can show expected vs actual.
- Consumes: Task 1 (`jsonSchema` not needed here: the challenge object is large and already repaired by `extractJson`), Task 4.

- [ ] **Step 1: Failing tests** (extend the Round 2 suite, fake LLM/executor):
  - `opens the round after challenge 1 validates; challenge 2 arrives later` (block challenge 2; assert `CODING_IN_PROGRESS`, 1 challenge in `GET coding`, `generation.status "generating"`; release; 2 challenges, `"ready"`).
  - `hedged generation returns the first valid challenge and aborts the loser` (fake LLM: call A resolves invalid after 50 ms, call B valid after 10 ms; expect B's title, A's signal aborted).
  - `a failed challenge 2 leaves the round usable as partial`.
  - `run returns verdict Accepted / Wrong Answer / Compilation Error / Time Limit Exceeded / Runtime Error` (five fake executor outcomes; assert `verdict` and that `Wrong Answer` on a public test includes `expected` and `actual`).
  - `submit returns a verdict and never leaks hidden input or expected` (serialize the response, assert it contains none of the hidden test strings).
  - Existing tests (reference validation, hidden-data hygiene, scoring) pass unchanged.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** Keep `validateAgainstReference` as is. Move the generation-status bookkeeping next to the transition. Lifecycle sweeper: restart stranded `generating` coding jobs like Task 2 Step 4.
- [ ] **Step 4: Run** `npm test -w @praman/api`. Expected: PASS vs baseline. **Step 5: Commit** `feat(api): coding round opens after the first validated challenge, verdicts on every run`.

---

### Task 6: Round 2 web: instant workspace shell

**Files:**
- Create: `features/mock-interview/components/{ProblemPane,EditorPane,ConsolePane,VerdictBanner}.tsx`, `features/mock-interview/hooks/useCodingWorkspace.ts`
- Modify: `features/mock-interview/components/CodingScreen.tsx`

**Interfaces:**
- Consumes: Task 5 payloads (`generation`, `verdict`, per-test `expected`/`actual`).
- Produces: `useCodingWorkspace(sessionId): { challenge | null; challenges; generation; lang; setLang; code; setCode; run(): Promise<void>; submit(): Promise<void>; busy: "run" | "submit" | null; lastRun; submission; clock }`. Per-language buffers (`${challengeId}:${lang}`) are preserved when the language switches (existing behaviour, lifted unchanged); drafts autosave through the existing `PUT .../draft`.

- [ ] **Step 1: Render the shell whenever `state ∈ {GENERATING_CODING_TEST, CODING_IN_PROGRESS}`:** split panes (problem | editor + console) appear immediately; Monaco loads with a language-appropriate placeholder (`starterFor` already exists server-side; for the pre-problem moment use a client-side `// Your starter code will appear here` comment and swap in the real starter only if the buffer is untouched); problem pane shows `Skeleton` blocks and "Preparing your challenge (about 20-40 s)"; **Run** and **Submit** disabled with a tooltip until the challenge exists; timer reads "starts when the problem is ready".
- [ ] **Step 2: Console and verdict.** `VerdictBanner` shows the verdict, `passed/total`, max time; the console lists public tests with Expected / Actual / Stdout / time; hidden tests show only "Hidden test N: Passed/Failed (status)". **Run Code** = public tests, **Submit** = public + hidden (existing endpoints). Multi-challenge: a tab per challenge, later tabs show a skeleton chip until they arrive.
- [ ] **Step 3: Remove** the full-screen `<Loader>` branch for `GENERATING_CODING_TEST` and the "Start coding round" gating copy that implies a long wait (keep the executor-not-configured and skip-round states exactly as they are).
- [ ] **Step 4: Verify** typecheck/lint/build, then in the browser pane with `dev:local` (Piston is required for execution: if `PISTON_URL` is unreachable, verify the shell and the not-configured state only and record "execution unverified"). Check: shell visible < 1 s after Start, language switch keeps edits, Run shows verdict, no console errors.
- [ ] **Step 5: Commit** `feat(web): coding round renders an instant workspace shell with verdicts`.

---

### Task 7: Interview state machine (shared) and server loop

**Files:**
- Create: `packages/shared/src/interviewMachine.ts`, `packages/shared/src/interviewMachine.test.ts`, `apps/api/src/tests/aimockInterviewLoop.test.ts`
- Modify: `packages/shared/src/aimock.ts` (config: optional `interviewMinutes`), `apps/api/src/modules/aimock/interview.ts`, `interviewer.ts`, `session.ts` (message model `source`), `apps/api/src/db/models/AiMock.ts`, `aimockFakes.ts`, `aimock.test.ts` (Round 3 tests)

**Interfaces:**
- Produces in `interviewMachine.ts`:
  - `type InterviewStage = "IDLE" | "GREETING" | "ASKING_QUESTION" | "LISTENING_OR_TYPING" | "EVALUATING_ANSWER" | "FOLLOW_UP" | "NEXT_QUESTION" | "WRAPPING_UP" | "COMPLETED"`
  - `type WrapReason = "time" | "max_questions" | "student"`; `type AnswerQuality = "strong" | "ok" | "weak" | "unclear"`
  - `interface InterviewMachine { stage: InterviewStage; questionIndex: number; followUpsOnCurrent: number; wrapReason: WrapReason | null }`
  - `interface MachineLimits { plannedSec: number; maxQuestions: number }`
  - `type MachineEvent = { type: "JOINED" } | { type: "AI_SPOKE" } | { type: "STUDENT_ANSWERED" } | { type: "EVALUATED"; quality: AnswerQuality; elapsedSec: number } | { type: "TICK"; elapsedSec: number } | { type: "STUDENT_ENDED" }`
  - `type Directive = "greet" | "ask_followup" | "ask_next" | "wrap_up" | "none"`
  - `initialMachine(): InterviewMachine`; `maxQuestionsFor(plannedSec: number): number` (`clamp(round(plannedSec / 150), 4, 10)`); `reduce(m, e, lim): { machine: InterviewMachine; directive: Directive }`; `endAllowed(m: InterviewMachine): boolean` (true only in `WRAPPING_UP`); `WRAP_WARNING_SEC = 120`; `interviewClock(elapsedSec: number, plannedSec: number): { remainingSec: number; warn: boolean; over: boolean }`.
- Rules for `reduce` (pure, total, never throws): `JOINED` IDLE→GREETING + `greet`; `AI_SPOKE` GREETING|ASKING_QUESTION|FOLLOW_UP|NEXT_QUESTION→LISTENING_OR_TYPING (GREETING also sets `questionIndex = 1`), `WRAPPING_UP`→COMPLETED; `STUDENT_ANSWERED` LISTENING→EVALUATING_ANSWER; `EVALUATED`: if `elapsedSec >= plannedSec` → WRAPPING_UP("time") + `wrap_up`; else if `followUpsOnCurrent === 0 && quality !== "strong"` → FOLLOW_UP, `followUpsOnCurrent = 1`, `ask_followup`; else if `questionIndex >= maxQuestions` → WRAPPING_UP("max_questions") + `wrap_up`; else NEXT_QUESTION, `questionIndex + 1`, `followUpsOnCurrent = 0`, `ask_next`; `TICK` at LISTENING with `elapsedSec >= plannedSec` → WRAPPING_UP("time") + `wrap_up`, and at any non-COMPLETED stage with `elapsedSec >= plannedSec + 150` → COMPLETED; `STUDENT_ENDED` from any stage except COMPLETED → COMPLETED + `none`; events invalid for the current stage return the machine unchanged with `none`.
- Produces in the API: persisted `rounds.interview.machine`; `interviewer.ts`: `answerCheckSchema` (`{ quality: AnswerQuality; note: string }`), `evaluateAnswer(session, studentText): Promise<AnswerQuality>` (FAST model, `ANSWER_CHECK_JSON_SCHEMA`, `maxTokens 120`, `temperature 0`, 4 s timeout, any failure → `"ok"`); `CUES` gain directive-specific cues (`greet`, `ask_followup`, `ask_next`, `wrap_up`) replacing `begin`/`timeUp`/`closing`; WS `{ t: "chat", id, text }` handled like `turn` with `source: "chat"`; server emits `{ t: "student_msg", seq, text, source }` after saving each student message and `{ t: "stage", stage, questionIndex, maxQuestions }` on every machine change; AiMockMessage gains optional `source: "voice" | "chat"` (default `"voice"`).

- [ ] **Step 1: Failing shared tests** (`interviewMachine.test.ts`): the full happy path `JOINED → AI_SPOKE → STUDENT_ANSWERED → EVALUATED(weak) → AI_SPOKE → STUDENT_ANSWERED → EVALUATED(ok) → ask_next` (exactly one follow-up per question); `strong answer skips follow-up`; `max questions wraps up`; `time wraps up from EVALUATED and from TICK`; `endAllowed is false in every stage except WRAPPING_UP` (loop over all stages); `STUDENT_ENDED completes from any stage and is idempotent`; `invalid events are ignored`; `maxQuestionsFor(600)=4, (900)=6, (1500)=10`; `interviewClock(1080, 1200)` → `warn true, over false`.
- [ ] **Step 2: Run** `npm test -w @praman/shared -- src/interviewMachine.test.ts` → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Reproduce the loop bug first** (`aimockInterviewLoop.test.ts`): `reproduces: a model that sets end:true on its first turn ends the interview before any answer` using the *current* code path and the fake driver (expect it to fail on the new assertion `state stays INTERVIEW_IN_PROGRESS after the greeting`). Write the actual cause you observe (model `end`, `timeUp` cue, or `plannedSec`) at the top of the test file; if none of the three reproduces, stop and report to the user instead of guessing.
- [ ] **Step 6: Failing server tests** in the same file: `greeting is spoken once and asks question 1` (exactly one interviewer message before the first answer; stage `LISTENING_OR_TYPING`, `questionIndex 1`); `meta.end is ignored unless the machine is WRAPPING_UP`; `a weak answer gets exactly one follow-up, then the next question`; `reaching maxQuestions produces one closing turn then COMPLETED`; `timer expiry (set plannedSec small) wraps up once and never repeats the goodbye`; Review Focus 3: `chat answer while the interviewer is speaking interrupts, is saved once, and a replayed chat id is ignored`; `chat and voice answers are evaluated identically and both appear in the transcript with their source`; Review Focus 5: `a session without rounds.interview.machine starts at IDLE and works`.
- [ ] **Step 7: Implement in `interview.ts`:** hold `machine` on the `Room` (load from `rounds.interview.machine`, default `initialMachine()`); `onHello` dispatches `JOINED`; `onTurn`/`chat` dispatch `STUDENT_ANSWERED`, call `evaluateAnswer`, dispatch `EVALUATED`, then `runAiTurn(directive)`; `onTick` dispatches `TICK` (replacing the `timeUp` branch); `parseMeta(...).end` is applied only when `endAllowed(machine)`; after the goodbye `AI_SPOKE` → COMPLETED → `finish()`. Add a module-level `Map<sessionId, Room>` so `endInterviewRest` can close a live room. Persist the machine after each event.
- [ ] **Step 8: Prompt rewrite** in `interviewer.ts` (`interviewerSystem`): state the role and structure in the greeting directive; add "Never say the session or interview is ending unless the cue says WRAP UP"; remove the instruction that lets the model decide when to end; keep the untrusted-data fencing and the META protocol (`phase`, `covered`, `difficulty`), dropping `answerQuality`/`end` from what the model must produce (parsing stays tolerant).
- [ ] **Step 9: Optional length.** `AIMOCK_CONFIG_SCHEMA` accepts `interviewMinutes?: 15 | 20 | 25 | 30`; `POST /sessions` writes `plannedSec = (interviewMinutes ?? lengthDefault) * 60`. Test: `interviewMinutes overrides plannedSec; omitted keeps the length preset`.
- [ ] **Step 10: Run** `npm test` (shared + api). Update existing Round 3 tests/fakes only where the protocol changed (the fake model must now emit the new cue-driven turns); do not weaken assertions about evidence verification, barge-in or reconnect. Expected: PASS vs baseline.
- [ ] **Step 11: Commit** `feat: deterministic interview state machine, one follow-up per question, chat answers`.

---

### Task 8: Interview room web: timer, chat panel, bulletproof End

**Files:**
- Create: `features/mock-interview/components/{ChatPanel,InterviewTimer,StageBadge}.tsx`
- Modify: `features/mock-interview/hooks/useInterview.ts`, `components/InterviewRoom.tsx`, `components/NewInterview.tsx` (interview length select 15/20/25/30), `services/audio.ts`

**Interfaces:**
- Consumes: Task 7 events `student_msg`, `stage`, `clock`; `interviewClock`, `WRAP_WARNING_SEC` from shared.
- Produces from `useInterview`: `lines: Array<{ seq: number; role: "interviewer" | "student"; text: string; source?: "voice" | "chat" }>` (single source of truth for both captions and the chat panel), `sendChat(text: string): void`, `stage`, `questionIndex`, `maxQuestions`, `end(): Promise<void>`, `teardown(): void` (idempotent).

- [ ] **Step 1: Timer.** `InterviewTimer` shows remaining time (countdown), turns amber at `remainingSec <= WRAP_WARNING_SEC` with a polite `aria-live` message "2 minutes left: the interviewer will start wrapping up", and shows "Wrapping up" when the server stage is `WRAPPING_UP`. The server clock event is authoritative; between ticks the hook interpolates locally.
- [ ] **Step 2: Chat panel.** Collapsible side panel (`aside`, toggle button with `aria-expanded`, opens by default on narrow screens when mic is denied or unavailable) rendering `lines`; an input + Send button submits via `sendChat`; Enter sends, Shift+Enter newlines; disabled while `phase !== "live"`. Mic muted, denied or missing never blocks the interview: the room starts in chat-only mode (existing `sttKind === "none"` path is generalised). Replace the old bottom typed-answer form.
- [ ] **Step 3: Bulletproof End.** `end()` first runs `teardown()` synchronously: `player.cancel()`, `speechSynthesis.cancel()`, `vad.stop()`, `stt.stop()`, `mediaStore.stopAll()` (mic and camera tracks), close avatar tracks, abort pending fetches; then fires `{ t: "end" }` over the socket and `POST /interview/end` in parallel (both best-effort, errors swallowed), closes the socket, and calls `onEnded()` immediately, which navigates to the report (the report page already polls while `EVALUATING`). No `setTimeout` gate before navigation. `useEffect` unmount also calls `teardown()`.
- [ ] **Step 4: Verify.** typecheck/lint/build. Browser pane against `dev:local`: join the room (no real mic is available in the pane: the mic path stays **unverified**; verify chat-only), send chat answers, see follow-up then next question, watch the stage badge, click End mid-speech and confirm: audio stops, navigation to the report is immediate, `navigator.mediaDevices` tracks (checked with `javascript_tool` on `mediaStore`) are `readyState "ended"`. Review Focus 4: also run with the socket killed first (`javascript_tool` closing it) and with the REST call blocked via the browser network tools.
- [ ] **Step 5: Commit** `feat(web): interview timer, chat panel and immediate clean exit`.

---

### Task 9: Male-only voices and personas

**Files:**
- Create: `packages/shared/src/voices.ts`, `packages/shared/src/voices.test.ts`
- Modify: `packages/shared/src/aimock.ts` (personas), `apps/api/src/modules/aimock/speech.ts`, `features/mock-interview/hooks/useInterview.ts` (browser fallback voice), `docs/AI_MOCK_INTERVIEW.md`

**Interfaces:**
- Produces: `MALE_VOICES: ReadonlyArray<{ id: string; label: string }>` containing only voices verified on the hosted Magpie function (start from the three already in use: `Magpie-Multilingual.EN-US.Jason`, `.Ray`, `.Leo.Calm`; add others only after Step 1); `DEFAULT_MALE_VOICE: string` (= Jason); `voiceForPersona(personaId: string): string` (unknown or legacy id → default); `Persona.gender` narrowed to `"male"`.

- [ ] **Step 1: Verify the live voice list** (needs `NVIDIA_API_KEY`): a scratchpad script calls the Riva `GetRivaSynthesisConfig` for the configured function and prints voice names; keep only male English ones. Without a key, ship with the three known-good voices and note "voice list unverified".
- [ ] **Step 2: Failing tests:** `every persona is male and maps to a voice in MALE_VOICES`; `no voice id in speech config appears outside MALE_VOICES` (import `PERSONA_VOICES`, assert subset); `voiceForPersona("eng-manager")` and `("hr")` (legacy ids) and `("nonexistent")` return a male voice, never throw.
- [ ] **Step 3: Implement.** Re-cast `eng-manager` and `hr` as male (new names, same ids, same `interviewType`/`focus`); update attire so the 3D head/clothing stay coherent; `PERSONA_VOICES` becomes derived from `voiceForPersona`; browser fallback picks from `/male|david|mark|daniel|guy|ravi|alex|james|george|google uk english male/i`, else the first English voice with pitch 0.85 and a visible "voice-only fallback" note; delete every female branch (`gender === "female"` in `useInterview.ts`). Search for stragglers: `grep -rniE "female|aria|mia|priya|meera|samantha|zira" apps packages docs --include=*.ts --include=*.tsx --include=*.md`.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: PASS; update the seeded personas text in `docs/AI_MOCK_INTERVIEW.md` (LiveAvatar paragraph still says "male or female").
- [ ] **Step 5: Commit** `feat: male-only interviewer personas and voices`.

---

### Task 10: 3D interviewer polish and WebGL fallback

**Files:**
- Modify: `features/mock-interview/components/Avatar3D.tsx`, `components/InterviewRoom.tsx` (fallback copy)

**Interfaces:**
- Consumes: existing `Avatar3DProps` (`persona`, `agent`, `analyser`, `fallbackEnergy`, `onStatus`); no prop changes.

- [ ] **Step 1: Measure before changing.** In the browser pane record frame time and draw calls for the room (`javascript_tool` reading `renderer.info` through a dev-only hook, or `performance.now` deltas over 120 frames); note the numbers. (Doc says the pane could not run animation frames in the past: if so, record "perf unverified" and skip numeric claims.)
- [ ] **Step 2: Polish, within the current rig:** key/fill/rim lighting values and tone mapping exposure; subtle head sway amplitude tied to `agent` (listening: small nods; speaking: amplitude follows analyser energy; thinking: slight gaze up); cap `dpr` at `[1, 1.5]`, `frameloop="always"` only while the tab is visible (pause on `visibilitychange`); dispose geometry/materials on unmount. Keep every existing blendshape mapping.
- [ ] **Step 3: Fallback.** When `webglAvailable()` is false or the GLB fails, the existing `VoiceOnly` view shows a speaking ring driven by `level`/`fallbackEnergy` plus the persona name and a one-line reason; add a `role="status"` message. No fake face.
- [ ] **Step 4: Verify** typecheck/lint/build; in the browser pane check the room renders, force the fallback by overriding `HTMLCanvasElement.prototype.getContext` to return null before load, confirm the fallback and that chat still works. Compare against Step 1 numbers or record "unverified".
- [ ] **Step 5: Commit** `feat(web): interviewer lighting, motion and WebGL fallback polish`.

---

### Task 11: Structured report, optional audio recording, history dashboard

**Files:**
- Create: `apps/api/src/modules/aimock/recording.ts`, `apps/api/src/tests/aimockRecording.test.ts`, `features/mock-interview/hooks/useRecorder.ts`, `features/mock-interview/components/{ScoreTrend,RecordingPlayer,RubricBreakdown}.tsx`
- Modify: `packages/shared/src/aimock.ts` (`interviewEvaluationSchema.questions[].good/missing`, `ReportSummary`), `evaluation.ts`, `report.ts`, `router.ts` (ticket consent, recording routes, delete/export/erase), `features/mock-interview/components/{HistoryScreen,ReportScreen,LobbyScreen}.tsx`, `apps/api/src/modules/privacy/*` (export/erase includes recordings), `docs/AI_MOCK_INTERVIEW.md`

**Interfaces:**
- Produces:
  - Evaluation schema: `questions[].good: softStr(400).default("")`, `questions[].missing: softStr(400).default("")` (old stored evaluations parse unchanged). The evaluation call uses `jsonSchema: INTERVIEW_EVAL_JSON_SCHEMA` from Task 1.
  - Report `rubric: Array<{ key: "technicalDepth" | "problemSolving" | "communication" | "roleReadiness"; label: string; score: number | null; summary: string }>` built deterministically in `report.ts`: technicalDepth = interview group `technical` (0-10 → %), problemSolving = group `problemSolving`, communication = group `communication`, roleReadiness = `computeOverall(...).readiness`; a missing score stays `null`, never invented. Report also gets `nextPractice: string[]` = de-duplicated `missedConcepts` + weak aptitude topics + coding weak tags (max 8), no extra LLM call.
  - `recording.ts`: `saveRecording(session: SessionDoc, stream: Readable, mime: string, userId: string): Promise<{ bytes: number }>` (GridFS bucket `aimock_recordings`, metadata `{ tenantId, userId, sessionId }`, cap 25 MB, mime allowlist `audio/webm | audio/ogg | audio/mp4`), `openRecording(session: SessionDoc): Readable | null`, `deleteRecording(sessionId: ObjectId): Promise<void>`.
  - Routes: ticket body `consent.recordAudio?: boolean` (default false; recorded in `consent`); `PUT /sessions/:id/interview/recording` (409 unless the session recorded consent and state ∈ `INTERVIEW_IN_PROGRESS | INTERVIEW_COMPLETED | EVALUATING | COMPLETED`); `GET /sessions/:id/interview/recording` (owner only, `Range` supported by piping GridFS `openDownloadStream` with `start`/`end`); report payload gains `recording: { available: boolean; bytes?: number; mime?: string }`.
  - `useRecorder(): { start(streams: { mic: MediaStream; playbackNode: AudioNode | null }): void; stop(): Promise<Blob | null> }` using `MediaRecorder` on a mix from `AudioContext.createMediaStreamDestination()`; unsupported browsers return `null` without error; upload on end.

- [ ] **Step 1: Failing API tests** (`aimockRecording.test.ts`): `refuses upload without recording consent`; `stores and streams the audio for the owner only, 404 for another student and another college` (two tenants from the seed helpers); `rejects non-audio mime and over-limit bodies`; `deleting the attempt deletes the recording`; `data export lists it without the bytes; erasure removes it`; `report without recording renders recording.available false` (Review Focus 5).
- [ ] **Step 2: Failing report tests** in `aimock.test.ts`: `report has the four rubric rows with null scores when evidence is insufficient`, `per-question good and missing are present and old evaluations without them parse`, `nextPractice has no duplicates and at most 8 entries`.
- [ ] **Step 3: Implement** the API pieces; run `npm test -w @praman/api`. Expected PASS.
- [ ] **Step 4: Lobby consent.** Add an unchecked "Also record my audio so I can replay this interview (stored privately, deletable)" checkbox; the existing mic + transcript consent stays required. Declining never blocks the interview. Update the privacy copy and `docs/AI_MOCK_INTERVIEW.md` "Privacy" section (it currently says no audio is stored).
- [ ] **Step 5: History dashboard** (`HistoryScreen`): stat cards (interviews taken, average overall, readiness) from `GET /aimock/dashboard`; `ScoreTrend` (inline SVG line chart of `trend`, overall + three rounds, accessible `<title>`/table fallback; no new chart dependency); attempts list with report link, `RecordingPlayer` (`<audio controls>` against the recording route, shown only when `available`), delete; `EmptyState` with a "Start your first mock interview" action when there are no completed attempts (hidden `Table`); loading uses `Skeleton`. `ReportScreen` renders `RubricBreakdown`, per-question good/missing, the improvement plan and `nextPractice`.
- [ ] **Step 6: Verify** typecheck/lint/build; browser pane on a seeded completed attempt (create one through the fake-model path or use the demo seed if it has one: otherwise record "history with data unverified") and on a brand-new student for the empty state. Recording capture itself needs a real microphone: **unverified in the pane**; verify the upload route with a fixture file via `curl`.
- [ ] **Step 7: Commit** `feat: structured report rubric, opt-in audio recording and history dashboard`.

---

### Task 12: Final verification, docs, cleanup

**Files:**
- Modify: `docs/AI_MOCK_INTERVIEW.md`, `CLAUDE.md` (module list and the new `features/mock-interview` layout), `ARCHITECTURE.md` only if it names the moved files.

- [ ] **Step 1: Full checks.** `npm run typecheck && npm run lint && npm test && npm run build -w @praman/web`. Compare against the Task 0 baseline: only the known `roadmap.test.ts` failure may remain. Any new failure blocks completion.
- [ ] **Step 2: Residue search.** `grep -rn "components/aimock\|lib/interview\|lib/aimock" apps` returns nothing; `grep -rniE "female|aria\b|mia\b" apps packages --include=*.ts --include=*.tsx` returns nothing outside tests that assert absence; every `app/student/practice/**/page.tsx` is under 15 lines.
- [ ] **Step 3: Live walkthrough** (needs `NVIDIA_API_KEY` and `PISTON_URL`; if either is missing, say which round was not exercised live): `dev:local` + web, demo student, Short attempt: Round 1 opens after batch 1 and grows to 20; Round 2 shell renders at once and Run/Submit give verdicts in at least JavaScript and Python; Round 3 greeting once, a follow-up, chat answer, timer warning (use `interviewMinutes: 15` and an accelerated `plannedSec` through a test-only env override), End → report with rubric → history shows it. Optionally run `AIMOCK_LIVE=1 ... aimock.live.test.ts` and record the numbers.
- [ ] **Step 4: Docs.** Update `docs/AI_MOCK_INTERVIEW.md` (batching, structured-output mode that the probe found, state machine diagram of the nine stages, male voices, recording consent, "Not verified" list including real mic/speaker, recording capture, 3D perf) and `CLAUDE.md`.
- [ ] **Step 5: Commit** `docs: mock interview overhaul`. Then use `superpowers:finishing-a-development-branch`.

---

## Self-review

- **Spec coverage:** brief Task 1 → Tasks 1-3; Task 2 → Tasks 4-6; Task 3 → Tasks 7-8; Task 4 → Tasks 9-10; Task 5 → Task 11; Task 6 → Task 12 and per-task verify steps. Constraints: NVIDIA only (Global), zero regressions (baseline + additive fields + legacy-session tests), folder structure (Task 0), design system (Global, Tasks 6, 8, 11).
- **Not delivered as literally written:** statement/starter/samples are not streamed token by token; the problem appears when challenge 1 is *validated* so a student never sees a sample that a reference solution disagrees with (hedged generation targets 20-40 s instead). Video recording is excluded. `@base-ui-components/react` is not used because the project depends on `@base-ui/react`.
- **Type consistency:** `Verdict`, `AnswerQuality`, `InterviewStage`, `Directive`, `generation` shape, `retryWithBackoff` and `MALE_VOICES` are each defined once (Tasks 4, 7, 2/5, 1, 9) and only referenced later.
- **Known risks:** the answer-check call adds roughly 0.5 s per turn (measured against the documented 1-1.5 s reply time in Task 12); NIM's hosted model may reject `response_format` (handled by fallback, mode recorded); the loop-bug root cause is a hypothesis until Task 7 Step 5 reproduces it.
