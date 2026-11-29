import { Schema, model } from "mongoose";
import { SESSION_STATES } from "@praman/shared";
import { tenantPlugin } from "../tenantPlugin";

/**
 * AI Mock Interview persistence. Every collection is tenant-scoped (college isolation) and every query in the
 * module additionally filters by userId (student isolation).
 *
 * Mapping to the entity list in the brief:
 *   MockInterviewSession + InterviewConfiguration + AssessmentRound -> AiMockSession (config, rounds.*)
 *   AptitudeQuestion / AptitudeResponse                              -> AiMockQuestion / AiMockResponse
 *   CodingChallenge / CodingSubmission / CodingTestResult            -> AiMockChallenge / AiMockSubmission (results[])
 *   InterviewConversation + InterviewMessage                          -> AiMockSession.rounds.interview + AiMockMessage
 *   InterviewEvaluation / InterviewPerformanceReport                  -> AiMockEvaluation / AiMockReport
 *   InterviewerPersona                                                -> PERSONAS in @praman/shared (code, not data)
 */

const session = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    config: {
      type: new Schema(
        {
          role: { type: String, required: true },
          difficulty: { type: String, required: true },
          persona: { type: String, required: true },
          language: { type: String, required: true },
          length: { type: String, required: true },
          interviewMinutes: Number,
        },
        { _id: false },
      ),
      required: true,
    },
    state: { type: String, enum: SESSION_STATES, default: "CREATED", index: true },
    // INTERRUPTED returns here; FAILED retries from here.
    resumeState: String,
    failedFrom: String,
    error: String,
    // true while the attempt can still be worked on. The partial unique index below allows one active session per student.
    active: { type: Boolean, default: true },
    // Scoring weights, cut-offs and rubrics are snapshotted so a finished report never changes retroactively.
    scoring: { type: Schema.Types.Mixed, required: true },
    // Sanitised interview context built from the profile when the session was created.
    context: { type: Schema.Types.Mixed },
    rounds: {
      aptitude: {
        _id: false,
        startedAt: Date,
        deadlineAt: Date,
        submittedAt: Date,
        durationSec: Number,
        questionCount: Number,
        generation: { type: Schema.Types.Mixed },
        result: { type: Schema.Types.Mixed }, // deterministic score
        analysis: { type: Schema.Types.Mixed }, // AI narrative: { status, data }
      },
      coding: {
        _id: false,
        startedAt: Date,
        deadlineAt: Date,
        finishedAt: Date,
        durationSec: Number,
        skippedAt: Date,
        skipReason: String,
        generation: { type: Schema.Types.Mixed },
        result: { type: Schema.Types.Mixed },
      },
      interview: {
        _id: false,
        lobbyAt: Date,
        startedAt: Date,
        endedAt: Date,
        plannedSec: Number,
        elapsedSec: { type: Number, default: 0 },
        phase: String,
        coverage: { type: [String], default: [] },
        difficulty: String,
        pausedMs: { type: Number, default: 0 },
        // The conversation state machine (packages/shared interviewMachine.ts). Absent on sessions saved before it existed.
        machine: { type: Schema.Types.Mixed },
        disconnectedAt: Date,
        consent: { _id: false, microphone: Boolean, camera: Boolean, storeTranscript: Boolean, recordAudio: Boolean, version: String, at: Date },
        recording: { type: Schema.Types.Mixed }, // { fileId, bytes, mime, savedAt } of the GridFS audio, when the student opted in
        provider: { type: Schema.Types.Mixed },
        latency: { type: Schema.Types.Mixed },
        endReason: String,
        evaluation: { type: Schema.Types.Mixed }, // { status, error? }
      },
    },
    usage: { _id: false, llmCalls: { type: Number, default: 0 }, execRuns: { type: Number, default: 0 } },
    lastActiveAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    completedAt: Date,
  },
  { timestamps: true, minimize: false },
);
session.index({ tenantId: 1, userId: 1 }, { unique: true, partialFilterExpression: { active: true }, name: "one_active_session_per_student" });
session.plugin(tenantPlugin);
export const AiMockSession = model("AiMockSession", session);

const question = new Schema(
  {
    sessionId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    qid: { type: String, required: true },
    order: { type: Number, required: true },
    statement: { type: String, required: true },
    options: { type: [String], required: true },
    correctIndex: { type: Number, required: true }, // never sent to the browser before submission
    explanation: { type: String, required: true }, // ditto
    topic: String,
    category: String,
    difficulty: String,
    marks: { type: Number, default: 1 },
    expectedSeconds: Number,
    checked: { type: Boolean, default: false }, // true when a deterministic calculation check passed
  },
  { timestamps: true },
);
question.index({ sessionId: 1, qid: 1 }, { unique: true });
question.plugin(tenantPlugin);
export const AiMockQuestion = model("AiMockQuestion", question);

const response = new Schema(
  {
    sessionId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    qid: { type: String, required: true },
    selected: { type: Number, default: null },
    marked: { type: Boolean, default: false },
    timeSpentSec: { type: Number, default: 0 },
  },
  { timestamps: true },
);
response.index({ sessionId: 1, qid: 1 }, { unique: true });
response.plugin(tenantPlugin);
export const AiMockResponse = model("AiMockResponse", response);

const testSchema = new Schema({ input: String, expected: String }, { _id: false });
const challenge = new Schema(
  {
    sessionId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    order: { type: Number, required: true },
    title: String,
    statement: String,
    inputSpec: String,
    outputSpec: String,
    constraints: [String],
    samples: [{ _id: false, input: String, output: String, explanation: String }],
    starter: { type: Schema.Types.Mixed }, // { [language]: code }
    publicTests: [testSchema],
    hiddenTests: [testSchema], // never sent to the browser
    referenceSolution: String, // never sent to the browser
    expectedTimeComplexity: String,
    expectedSpaceComplexity: String,
    topic: String,
    skillTags: [String],
    challengeType: String,
    rubricNotes: String,
    hints: [String],
    limits: { _id: false, timeMs: Number, memoryMb: Number },
    validation: { _id: false, ok: Boolean, executor: String, at: Date, rejectedTests: Number },
    draft: { _id: false, language: String, code: String, savedAt: Date },
  },
  { timestamps: true },
);
challenge.index({ sessionId: 1, order: 1 }, { unique: true });
challenge.plugin(tenantPlugin);
export const AiMockChallenge = model("AiMockChallenge", challenge);

const submission = new Schema(
  {
    sessionId: { type: Schema.Types.ObjectId, required: true },
    challengeId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    kind: { type: String, enum: ["run", "submit"], required: true },
    final: { type: Boolean, default: false },
    language: String,
    code: { type: String, maxlength: 40_000 },
    compile: { _id: false, ok: Boolean, output: String },
    results: [{ _id: false, index: Number, public: Boolean, passed: Boolean, status: String, timeMs: Number, memoryKb: Number, stdout: String, stderr: String }],
    passed: Number,
    total: Number,
    maxTimeMs: Number,
    maxMemoryKb: Number,
    executor: String,
    score: { type: Schema.Types.Mixed },
    evaluation: { type: Schema.Types.Mixed }, // { status: pending|ready|failed, data?, model?, error? }
  },
  { timestamps: true },
);
// One final submission per challenge: a double click or a replayed request cannot create a second one.
submission.index({ challengeId: 1 }, { unique: true, partialFilterExpression: { final: true }, name: "one_final_submission" });
submission.plugin(tenantPlugin);
export const AiMockSubmission = model("AiMockSubmission", submission);

const message = new Schema(
  {
    sessionId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    seq: { type: Number, required: true },
    role: { type: String, enum: ["interviewer", "student"], required: true },
    text: { type: String, required: true, maxlength: 6000 },
    phase: String,
    interrupted: { type: Boolean, default: false },
    // How the student answered: spoken (default, also for old rows) or typed in the chat panel.
    source: { type: String, enum: ["voice", "chat"], default: "voice" },
    meta: { type: Schema.Types.Mixed },
  },
  { timestamps: true },
);
message.index({ sessionId: 1, seq: 1 }, { unique: true });
message.plugin(tenantPlugin);
export const AiMockMessage = model("AiMockMessage", message);

const evaluation = new Schema(
  {
    sessionId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    kind: { type: String, enum: ["interview"], required: true },
    data: { type: Schema.Types.Mixed },
    score: { type: Schema.Types.Mixed },
    // Skills this interview backed (project-backed at most), computed on the server from transcript-verified quotes.
    // Only skill names and counts: deleting the transcript removes the quotes but not these tags.
    signals: { type: [{ _id: false, skill: String, quotes: Number }], default: undefined },
    model: String,
    promptHash: String,
  },
  { timestamps: true },
);
evaluation.index({ sessionId: 1, kind: 1 }, { unique: true });
evaluation.plugin(tenantPlugin);
export const AiMockEvaluation = model("AiMockEvaluation", evaluation);

const report = new Schema(
  {
    sessionId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    data: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true, minimize: false },
);
report.index({ sessionId: 1 }, { unique: true });
report.plugin(tenantPlugin);
export const AiMockReport = model("AiMockReport", report);
