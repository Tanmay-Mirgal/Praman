# Decisions

Where the spec was ambiguous I chose the simplest option that satisfies the hard rules.

- **GitHub token is never stored.** It lives only as an AES-256-GCM encrypted claim inside the signed httpOnly session cookie, is decrypted for the single import/viva request, and is dropped on consent revoke or logout. `User.githubTokenEnc` exists in the schema but is unused. Trade-off: after the 8h session expires the student signs in with GitHub again to import or start a viva.
- **Tenant scoping** uses `AsyncLocalStorage` + a Mongoose plugin. Queries without a context throw. The only escape hatch is `unscoped(query)` (seed + login/GitHub-login lookup). `Tenant`, `Skill`, `Role` (target roles) and `LlmCache` are global collections.
- **Audit appends are serialized per tenant in-process** (promise queue) on top of the atomic `$inc` counter, so the hash chain cannot fork. This assumes a single API instance, which is fine for the MVP. Audit payloads never contain code content.
- **Extra approval kind `attestation`.** The spec lists three kinds; mentor attestation needs its own queue item. A mentor cannot approve their own attestation.
- **Extra read endpoints** not in the spec list: `GET /api/attestations/students` (mentor student picker), `GET /api/drives` (officer list). Error bodies stay `{error:{code,message}}`.
- **Low-confidence approvals** (`needs_review`) verify the skill when approved by a human, subject to the same evidence/attestation check.
- **Drive clash** = same UTC calendar date.
- **Decisions** are created lazily when a student opens `/me/drives` (and in bulk on rule publish). A new decision is written only when the rule version or the input snapshot hash changed; an upheld appeal override stays in force for its rule version. Replay of an override compares against the decision it superseded.
- **Expiry** runs on server start for every tenant and via `POST /api/admin/run-expiry` (own tenant). An expired skill can return to `evidence_linked` when new evidence is imported, then be re-verified.
- **AI fixtures.** With `AI_CACHE_ONLY=true` and no `LlmCache` hit, `ai/fixtures` returns deterministic stand-ins: generic code-understanding questions, a grader that quotes the first code line and scores by answer length, and keyword matching for JDs. They are not model output; they exist only so the demo works if NVIDIA is down, and flow through the same zod + quote-validation safeguards. Live responses are cached in `LlmCache` keyed by sha256(model + prompt).
- **Skill detection** is purely deterministic (`modules/github/mapping.ts`): extensions, `package.json`, `requirements.txt`, `pom.xml`, `Dockerfile`, workflow files. `contentHash` is sha256 of path + git blob SHA (no file download needed for evidence).
- **Test DB location.** `mongodb-memory-server` binaries and temp files are kept in `.cache/` (gitignored) because the system drive can be full.
- **UI components** are hand-written shadcn-style primitives (Radix Dialog/Tabs + Tailwind) rather than generated through the shadcn CLI, to keep installs non-interactive.

## v2 decisions

- **Hard rule 4 widened (deliberately).** AI may also write and grade mock-interview answers and extract proposed dates from a company reply. Output is zod-validated, cached and logged as `agent.action`. AI still never touches eligibility, skill state, impact ratios, predictions or the audit chain, and mock results never feed eligibility or verification.
- **Mock interview questions are reviewed after the fact.** They are generated on demand and queued as an `interview_questions` approval so an officer can reject a bad set, rather than blocking the student on a human.
- **Machine test runs in the student's browser** (Web Worker, 3s timeout). No untrusted code runs on the server. The result is self-reported, clamped to the real test count, labelled practice, and never used for eligibility.
- **Bulk mail is simulated.** Nothing is sent. The outbox shows what would be sent, replies are pasted in, and an approved date creates a drive only if the day is still free.
- **Predictions suggest, humans decide.** A logistic regression is fit on previous-batch alumni (synthetic outcomes stored on `User.pastOutcome` / `pastFeatures`, because those students pre-date the platform). Gender and category are excluded. A student is at-risk only after an officer confirms an `at_risk_review`; students see a support plan, never a score.
- **Observed state** sits between claimed and evidence_linked. It comes from GitHub's language list for a repo the student authored in, without authored files for that skill. It never counts toward eligibility.
- **Confidence and coherence flags** (`packages/shared/src/confidence.ts`) only describe evidence strength. Flags such as "few commits for the amount of code" lower the number and prompt a closer look; they never block verification and never claim AI use.
- **Public proofs** are opt-in per verified skill, Ed25519 signed with a key derived from `JWT_SECRET` (HKDF). The public endpoint is explicitly unscoped, returns first name plus last initial only, and shows live status (valid, expired, revoked, no longer verified).
- **Erasure** deletes a student's skills, evidence, vivas, mock attempts, applications and proofs and clears personal fields. An anonymous user row stays so past decisions and the audit chain remain replayable.
- **Test workers are limited to 3** because many parallel `mongod` starts race on this machine.
