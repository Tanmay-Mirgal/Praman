# Praman Pitch Video Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produce `video/out/praman-pitch.mp4` (1920x1080, 30fps, 7:15-7:50) — a narrated, captioned walkthrough of the Student and Officer portals plus intro/outro motion graphics.

**Architecture:** Audio-first. `video/script.json` is the single source of truth (narration, lower-thirds, browser actions). TTS audio is generated and measured first; Playwright then records each scene padded/paced to its exact audio length; Remotion composes the per-scene clips + audio + captions + zoom callouts + cards. No drift because every visual duration derives from measured audio.

**Tech Stack:** Node 22, TypeScript (tsx), Playwright (Chromium, `recordVideo`), `edge-tts` (Python), ffmpeg/ffprobe 9.0 (already installed), Remotion 4 (`@remotion/captions`, `@remotion/google-fonts`).

**Spec:** the user's brief (pasted request, 2026-11-30). No separate spec file.

## Global Constraints

- Output: `video/out/praman-pitch.mp4`, H.264, 1920x1080, 30 fps, AAC audio, total 7:00–8:00.
- Isolated workspace: everything lives under `D:\praman\video\`. **Zero edits to `apps/` or `packages/`.** `video/` is added to root `.gitignore` only for `out/`, `.cache/`, `raw/`, `audio/` (scripts + `script.json` are committed). Root `package.json` workspaces are NOT modified; `video/` has its own `package.json` and `node_modules`.
- Fonts: `Plus Jakarta Sans` (UI/titles) + `JetBrains Mono` (labels/code), matching `apps/web/src/app/layout.tsx`.
- Voice: `en-IN-PrabhatNeural` (fallback `en-US-AndrewNeural`); narration ≈ 150 wpm → ~1,100 words total.
- Demo data only (seeded `@demo.test` accounts, password `demo1234`). No real emails, keys, or personal data on screen. `.env` secrets must never be visible in any frame.
- Disk: C: is 100% full (1.9 GB free), D: has 5.2 GB free → `PLAYWRIGHT_BROWSERS_PATH=D:\praman\video\.cache\browsers`, `npm_config_cache` and Remotion's Chrome also on D:. Budget ≈ 1.5 GB.
- Recording is run against the app in **local in-memory mode** (`api-local`), not Atlas.

## Review Focus

- **Live-AI nondeterminism / latency**: `.env` has `AI_CACHE_ONLY=false` and live NVIDIA + Piston keys. Round 1/2/3 generation can take 20–60 s or fail → recording must pre-warm a session and cut dead time; fall back to cache-only (`AI_CACHE_ONLY=true`) take if live fails.
- **Real SMTP configured** (`SMTP_HOST=smtp.gmail.com`): the Officer "bulk email" step could send real mail. Recording must run with SMTP vars blanked/pointed at a local sink and stop at the "queued" state.
- **Empty mock-interview history**: seed creates no mock sessions → History/Report screens would be empty; need a pre-recorded setup session (Task 3).
- **3D avatar / WebGL / microphone** in headless Chromium: Round 3 needs GPU flags and a fake media stream (`--use-fake-device-for-media-stream --use-fake-ui-for-media-stream`); headed mode fallback.
- **Clock-dependent seed data** (interview starting ~12 min after seed, 365-day expiry, 10-min qualifier timer): record immediately after a fresh seed; re-seed on retake.

---

## Phase 1 — Discovery Findings (read-only, done)

### Tool audit

| Item | Status |
|---|---|
| Node / npm / npx | v22.17.1 / 10.9.2 — installed |
| Python / pip | 3.11.0 / pip 22.3 — installed |
| ffmpeg / ffprobe | 9.0.2 full build — installed |
| git | 2.50.1 — installed |
| `edge-tts` | **missing** → `pip install edge-tts` |
| Playwright | **missing** (not in repo or global) → `npm i -D playwright` + `npx playwright install chromium` |
| Remotion | **missing**; no Remotion skill installed |
| Hyperframes skills (`hyperframes`, `hyperframes-cli`, `media-use`, `hyperframes-registry`) | installed — HTML→video alternative to Remotion |
| `video/` dir | does not exist |
| Existing Claude Code skills for video | `video-shotcraft`, `brag`, `hyperframes*` available |
| Free disk | C: 1.9 GB (critical), D: 5.2 GB |

**Recommended stack:** Playwright + edge-tts + Remotion (as you proposed). Hyperframes is already installed and is a valid alternative to Remotion (HTML/GSAP compositions, no React build); I recommend Remotion since you named it and it gives typed, frame-exact `<Sequence>` timing from audio durations. Remotion is free for individuals/teams ≤3 people; confirm that fits you.

**Missing dependencies (all run inside `video/`):**
```
cd video && npm init -y
npm i -D typescript tsx playwright @types/node
npm i remotion @remotion/cli @remotion/captions @remotion/google-fonts @remotion/media-utils react react-dom
npx playwright install chromium            # with PLAYWRIGHT_BROWSERS_PATH on D:
pip install edge-tts
```

### App demo-readiness

Routes found in `apps/web/src/app` (the brief's `/dashboard` is `(student)/dashboard`, URL `/dashboard`):

- Public: `/`, `/login`, `/onboarding`, `/p/[token]`
- Student: `/dashboard`, `/profile`, `/student/{skills,roadmap,targets,drives,interviews,badges,privacy}`, `/student/practice`, `/student/practice/history`, `/student/practice/[id]/{(hub),aptitude,coding,lobby,room,report}`
- Officer: `/officer`, `/officer/{drives,drives/new,drives/[id],drives/[id]/edit,signoffs,cohort,analytics,reports,students,students/[id]}`

All brief-listed routes exist. Component files confirm: `QualifierDialog`, `AppealDialog`/`AppealsPanel`, `ApplicantProofDrawer`, `SignoffQueue`/`RequestSignoffButton`, `CohortScreen`/`InterventionPlanner`/`GainReport`.

**Credentials (from seed, password `demo1234`):** student `student.a@demo.test`; officer `officer.a@demo.test`; second tenant `officer.b@demo.test` (for the isolation shot). `devLocal.ts` also creates `aarav.demo@demo.test` (rich profile: React, Node, PostgreSQL, TS, Python, Git + 2 projects) — **best student for Round 3 context**. Login is a normal form; Playwright can log in via the form (or `POST /api/auth/login` and reuse `storageState`) with no manual step.

**Data needing seeding/pre-warming:**

| Need | Seeded? | Action |
|---|---|---|
| Cohort heatmap, demand vs supply, interventions + gain | Yes (120 synthetic students/college, `Intervention`, `DemandSnapshot`) | verify visually in Task 2 |
| Drives with shortlist buckets, appeals, applications, sign-offs, email batches | Yes (`demoData.ts`) | verify an appeal exists for `student.a` or create one in setup |
| Skills at all 3 tiers + sign-off pending for `student.a` | Partially (random archetypes) | Task 3 setup script sets deterministic state via API |
| Mock-interview history / completed report | **No** (0 matches in seed) | Task 3 pre-runs one full session via API/UI and keeps its id |
| Public proof link `/p/[token]` | Generated on demand | Task 3 requests token via share API |
| Round 2 code execution | Needs Piston (`PISTON_URL` set to onlinecompiler.io) | smoke-test before recording |
| Round 3 speech/avatar | Riva + browser WebGL/mic | fake media flags; if unusable, record Round 3 from a headed session |

---

## File Structure

```
video/
  package.json, tsconfig.json
  script.json                  # source of truth: scenes[] {id, narration, lowerThird, actions[], highlights[]}
  src/
    schema.ts                  # zod Scene/Script types shared by all scripts
    tts.ts                     # script.json -> audio/<id>.mp3 + audio/durations.json (ffprobe)
    setup-demo.ts              # fresh seed + deterministic demo state + storageState; prints ids
    record.ts                  # Playwright runner -> raw/<id>.webm per scene
    cursor.ts                  # injected visible cursor + smooth move/click/scroll helpers
    actions.ts                 # action vocabulary (goto, hover, click, type, scroll, wait, zoom)
    captions.ts                # narration -> timed caption pages
    remotion/
      Root.tsx, Composition.tsx
      scenes/{Card,Browser,LowerThird,Captions,ZoomHighlight,Outro}.tsx
      theme.ts                 # tokens copied from apps/web globals.css (read-only)
  audio/ raw/ out/ .cache/     # git-ignored
```

---

## Storyboard & Timing (target 7:45)

Narration budget at ~150 wpm; scene length = max(audio, minimum action time).

| # | Time | Scene | Visual | ~Words |
|---|---|---|---|---|
| 1 | 0:00–0:45 | Hook & Problem | Motion graphics only: 3 pain-point cards (unverified resume claims → manual TPO shortlisting → unprepared students), logo reveal | 100 |
| 2 | 0:45–1:15 | Platform overview | `/` landing scroll, click to `/login`, sign in as student | 70 |
| 3 | 1:15–1:50 | Student: dashboard | `/dashboard` bento, Role Readiness ring | 80 |
| 4 | 1:50–2:25 | Student: skills | `/student/skills`: 3 tiers (Claimed / Project-Backed / Verified), 365-day expiry + Refresh plan, open Proof Drawer, **Request Sign-Off** | 85 |
| 5 | 2:25–2:45 | Roadmap & proof link | `/student/roadmap` repo-backed milestones → `/p/[token]` recruiter view | 50 |
| 6 | 2:45–3:15 | Targets | `/student/targets` best-fit companies + explicit skill gap | 70 |
| 7 | 3:15–3:45 | Drives & appeals | `/student/drives`: explainable eligibility, 10-min Qualifier dialog, Academic Appeal | 70 |
| 8 | 3:45–4:10 | Mock interview: start + Round 1 | `/student/practice` → new session → aptitude | 60 |
| 9 | 4:10–4:35 | Round 2 | Monaco IDE, run tests (pre-warmed) | 55 |
| 10 | 4:35–5:05 | Round 3 | lobby → 3D interviewer room (male, then brief female swap) | 70 |
| 11 | 5:05–5:15 | Report & history | `/report` rubric + `/practice/history` trend (pre-created session) | 30 |
| 12 | 5:15–5:45 | Officer overview | login as officer; `/officer` overview, drives list | 65 |
| 13 | 5:45–6:30 | Officer drive detail | `/officer/drives/[id]`: shortlist buckets, Instant Proof Drawer, Pre-Approval Review Modal, queued bulk email (sink SMTP), Appeals tab | 105 |
| 14 | 6:30–6:45 | Sign-offs | `/officer/signoffs` queue; approve one | 35 |
| 15 | 6:45–7:15 | Cohort | `/officer/cohort`: heatmap, demand vs supply, interventions + gain | 70 |
| 16 | 7:15–7:45 | Scale & outro | switch to `officer.b` (isolated data), audit-trail glimpse, closing CTA card | 65 |

Total ≈ 1,080 words ≈ 7:15 speech + ~30 s of silent-visual beats ≈ **7:45**.

---

## Tasks

### Task 1: Workspace scaffold, schema, and script.json

**Files:**
- Create: `video/package.json`, `video/tsconfig.json`, `video/src/schema.ts`, `video/script.json`, `video/src/schema.test.ts`
- Modify: root `.gitignore` (add `video/{out,raw,audio,.cache,node_modules}`)

**Interfaces:**
- Produces: `Scene = { id: string; narration: string; lowerThird?: {title: string; label: string}; kind: "card" | "browser"; actions: Action[]; highlights?: {selector: string; atMs: number; durMs: number}[] }`; `Action = {type: "goto"|"click"|"type"|"scroll"|"hover"|"wait"|"hold"; ...}`; `loadScript(): Scene[]`.

- [ ] **Step 1:** Write failing test `schema.test.ts`: `loadScript()` returns 16 scenes with unique ids `s01…s16`, every browser scene has ≥1 action, total narration words between 1,000 and 1,200.
- [ ] **Step 2:** Run `npx tsx --test src/schema.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement `schema.ts` (zod) and author `script.json` per the storyboard table (narration text, lower-thirds like `STUDENT PORTAL · Verified Skills`, actions with CSS/role selectors confirmed against the real pages while writing).
- [ ] **Step 4:** Run test → PASS.
- [ ] **Step 5:** Commit `feat(video): scaffold workspace and script schema`.

### Task 2: Demo state setup + route smoke check

**Files:** Create `video/src/setup-demo.ts`, `video/src/smoke.ts`.

**Interfaces:**
- Consumes: running `api-local` (:4000) and web (:3000).
- Produces: `video/.cache/demo-state.json` = `{ studentStorage: path, officerStorage: path, officerB: path, driveId: string, proofToken: string, practiceSessionId: string }`.

- [ ] **Step 1:** `setup-demo.ts`: logs in via `POST /api/auth/login` for `aarav.demo@demo.test` (student), `officer.a@demo.test`, `officer.b@demo.test`, saves Playwright `storageState` files. Sets deterministic state via existing API endpoints only (request a sign-off on one skill, create an appeal if none exists, obtain a share token from the share module, pick a drive with shortlist buckets + appeals) — no code changes in `apps/`.
- [ ] **Step 2:** `smoke.ts`: visits every storyboard URL for the right role; asserts HTTP 200, no console errors, and a non-empty-state marker (e.g. ≥1 row/card) per page; prints a table. Run it → expect all green; any empty page is added to a fix list in this plan before proceeding.
- [ ] **Step 3:** Pre-warm mock interview: run one complete session (Rounds 1–3 or skip-round flags) through the API; store `practiceSessionId`. If Piston/Riva unavailable, record the failing states as a blocker for user decision (do not fake output — project rule).
- [ ] **Step 4:** Commit `feat(video): demo state setup and route smoke check`.

### Task 3: Narration audio + durations (Step B)

**Files:** Create `video/src/tts.ts`, `video/src/tts.test.ts`.

**Interfaces:**
- Produces: `audio/<id>.mp3`, `audio/durations.json` as `Record<sceneId, seconds>`; `getDurations(): Record<string, number>`.

- [ ] **Step 1:** Test: after `npx tsx src/tts.ts`, every scene has an mp3 with `ffprobe` duration > 3 s and `sum(durations)` between 400 s and 480 s.
- [ ] **Step 2:** Implement: spawn `python -m edge_tts --voice en-IN-PrabhatNeural --rate=-3% --text … --write-media … --write-subtitles …` per scene (also saves word-boundary `.vtt` for captions), then `ffprobe -show_entries format=duration`. Cache by SHA of narration so only edited scenes regenerate.
- [ ] **Step 3:** Listen-check with the user on scenes 1–3 (voice approval gate). Commit `feat(video): tts generation with measured durations`.

### Task 4: Playwright recorder (Step C)

**Files:** Create `video/src/record.ts`, `cursor.ts`, `actions.ts`, `record.test.ts`.

**Interfaces:**
- Consumes: `getDurations()`, `demo-state.json`, `Scene.actions`.
- Produces: `raw/<id>.webm` whose duration is within ±0.25 s of `durations[id]`; `recordScene(scene: Scene, durationSec: number, ctx): Promise<string>`.

- [ ] **Step 1:** Test (unit, no browser): `planTimeline(actions, durationSec)` scales waits so the sum equals the audio length exactly and never gives a step < its minimum.
- [ ] **Step 2:** Implement `planTimeline`, then the runner: Chromium 1920x1080, `deviceScaleFactor 1`, `recordVideo` per scene context with the role's `storageState`, injected SVG cursor with eased `mouse.move` (steps ≥ 30), paced `scroll` via `requestAnimationFrame` easing, `hold` pads to audio length. Flags: `--use-gl=angle --enable-webgl --use-fake-device-for-media-stream --use-fake-ui-for-media-stream`. Env for the recorded stack: SMTP blanked, `AI_CACHE_ONLY=true` for the final take if live generation is flaky.
- [ ] **Step 3:** Run for scenes 2–4 first, inspect with `ffprobe` (duration match) and frame grabs `ffmpeg -ss 5 -i raw/s03.webm -frames:v 1` — check cursor visible, no secrets, no loading spinners; fix selectors.
- [ ] **Step 4:** Run all browser scenes; re-run only failed ones. Commit `feat(video): playwright scene recorder`.

### Task 5: Remotion composition (Step D)

**Files:** Create `video/src/remotion/**`, `video/src/captions.ts`, `captions.test.ts`.

**Interfaces:**
- Consumes: `script.json`, `durations.json`, `raw/*.webm`, `audio/*.mp3`, word VTTs.
- Produces: composition `PramanPitch` (1920x1080, 30 fps), `durationInFrames = Σ ceil(dur·30) + transitions`.

- [ ] **Step 1:** Test `captions.ts`: `toCaptionPages(vtt, maxChars=42)` yields ordered, non-overlapping pages covering the full scene duration.
- [ ] **Step 2:** Build `<Sequence>` per scene: card scenes (1, 16) animated with theme tokens (Linear/Vercel look: near-black bg, hairline borders, indigo accent, Plus Jakarta Sans titles, JetBrains Mono labels); browser scenes render `<OffthreadVideo>` inside a rounded frame with soft shadow; `LowerThird` slides in 0.5 s after scene start for 4 s; `ZoomHighlight` uses `highlights[]` (scale 1.0→1.25 on a clip rect with easing, 1.2 s); `Captions` bottom-centre, 2 lines max; 12-frame cross-fade between scenes; `<Audio>` per scene.
- [ ] **Step 3:** `npx remotion studio` preview scenes 1, 4, 13 with the user (design approval gate). Commit `feat(video): remotion composition`.

### Task 6: Render and QA (Step E)

**Files:** Create `video/src/qa.ts`.

- [ ] **Step 1:** `npx remotion render PramanPitch out/praman-pitch.mp4 --codec=h264 --crf=18 --concurrency=2` (low concurrency to respect RAM/disk).
- [ ] **Step 2:** `qa.ts` asserts via ffprobe: 1920x1080, 30 fps, h264+aac, duration 420–480 s, audio/video length delta < 0.1 s, file < 400 MB. Extract contact sheet (1 frame / 20 s) and check for blank frames and visible secrets.
- [ ] **Step 3:** User watches full video; list fix-ups; re-render only changed scenes. Commit scripts (not outputs).

---

## Self-Review

- **Spec coverage:** all brief sections map to scenes 1–16; Audio-First steps A–E map to Tasks 1, 3, 4, 5, 6; zero changes to `apps/`/`packages/` upheld.
- **Open decisions for the user:** (1) Remotion vs already-installed Hyperframes; (2) voice choice; (3) live AI vs cache-only recording; (4) whether to hit real Piston/NVIDIA during recording; (5) Round 3 avatar needs a headed/GPU session — OK to run non-headless?

---

## Revision 2026-11-30: 2-minute cut (supersedes the storyboard above)

Requested change: a **2-minute** pitch that opens "Hello there, we are Team Coding Gurus", then the problem statement, the solution, and the full student and officer workflow.

- Script: `video/script.json` (16 scenes, 223 words, voice `en-IN-PrabhatNeural` at +12%), generated by `video/src/gen-script.py`. The 8-minute draft is kept as `video/script.v1-8min.json`.
- Order: intro, problem, solution, student dashboard, skills and sign-off, roadmap and proof link, targets/drives/appeals, mock interview rounds 1-3, report, officer overview, drive shortlist, sign-offs, cohort, outro.
- Recording: `video/take.sh` (needs the `api-record` server, which blanks SMTP, sets `EMAIL_TRANSPORT=log` and `AI_CACHE_ONLY=true`). Round 3 clip is cut from a longer headed take with ffmpeg.
- Render: `npx prep.ts` then `npx remotion render PramanPitch out/praman-pitch.mp4`. Result: 1920x1080, 30 fps, 120.9 s.
- Known caveats: the mock-interview LLM layer ignores `AI_CACHE_ONLY` (live NVIDIA calls); the demo student changes with every API restart (sign-in roster is time dependent); some clips are sped up 1.4-2x to fit the short narration.
