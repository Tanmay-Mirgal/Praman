import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

// Load the repo-root .env regardless of the cwd workspace scripts run in.
const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, "../../../.env") });

export const config = {
  mongoUri: process.env.MONGODB_URI ?? "",
  jwtSecret: process.env.JWT_SECRET ?? "dev-insecure-secret-change-me",
  githubClientId: process.env.GITHUB_CLIENT_ID ?? "",
  githubClientSecret: process.env.GITHUB_CLIENT_SECRET ?? "",
  nvidiaApiKey: process.env.NVIDIA_API_KEY ?? "",
  nvidiaModel: process.env.NVIDIA_MODEL ?? "meta/llama-3.3-70b-instruct",
  // Per-task models. Interview turns want low latency; generation and evaluation want quality. Both default to NVIDIA_MODEL.
  nvidiaModelFast: process.env.NVIDIA_MODEL_FAST || process.env.NVIDIA_MODEL || "meta/llama-3.3-70b-instruct",
  nvidiaModelReasoning: process.env.NVIDIA_MODEL_REASONING || process.env.NVIDIA_MODEL || "meta/llama-3.3-70b-instruct",
  aimock: {
    // Code sandbox. kind "" means not configured: Round 2 then shows a configuration state instead of pretending to run code.
    executor: { kind: (process.env.EXECUTOR_KIND ?? (process.env.PISTON_URL ? "piston" : process.env.JUDGE0_URL ? "judge0" : "")) as "" | "piston" | "judge0", pistonUrl: process.env.PISTON_URL ?? "", pistonApiKey: process.env.PISTON_API_KEY ?? "", pistonMaxRunMs: Number(process.env.PISTON_MAX_RUN_MS ?? 3000), pistonMaxCompileMs: Number(process.env.PISTON_MAX_COMPILE_MS ?? 10000), judge0Url: process.env.JUDGE0_URL ?? "", judge0Key: process.env.JUDGE0_API_KEY ?? "", judge0KeyHeader: process.env.JUDGE0_KEY_HEADER ?? "X-RapidAPI-Key", judge0Host: process.env.JUDGE0_HOST ?? "" },
    // NVIDIA Riva speech over hosted gRPC (NVCF). Empty function id = not configured.
    riva: { server: process.env.RIVA_SERVER ?? "grpc.nvcf.nvidia.com:443", // Defaults are the NVIDIA-hosted Magpie TTS and Parakeet ASR functions (verified with a real key on 2026-11-29). Set to "off" to disable.
    ttsFunctionId: process.env.RIVA_TTS_FUNCTION_ID ?? "877104f7-e885-42b9-8de8-f6e4c6303969", asrFunctionId: process.env.RIVA_ASR_FUNCTION_ID ?? "1598d209-5e27-4d3c-8079-4751568b1081", ttsLanguage: process.env.RIVA_TTS_LANGUAGE ?? "en-US", ttsSampleRate: Number(process.env.RIVA_TTS_SAMPLE_RATE ?? 22050), asrSampleRate: 16000 },
    // Public WebSocket origin for the interview room (Vercel cannot proxy WebSockets, so the browser connects to the API host directly).
    wsPublicUrl: process.env.AIMOCK_WS_PUBLIC_URL ?? "",
    maxLlmCallsPerSession: Number(process.env.AIMOCK_MAX_LLM_CALLS ?? 160),
    maxExecRunsPerSession: Number(process.env.AIMOCK_MAX_EXEC_RUNS ?? 80),
    sessionTtlHours: Number(process.env.AIMOCK_SESSION_TTL_HOURS ?? 24),
  },
  // Outgoing email (Nodemailer). Without SMTP_HOST and SMTP_FROM the app says so (503 email_not_configured) instead of dropping mail.
  smtp: {
    host: process.env.SMTP_HOST ?? "",
    port: Number(process.env.SMTP_PORT ?? 587),
    user: process.env.SMTP_USER ?? "",
    pass: process.env.SMTP_PASS ?? "",
    from: process.env.SMTP_FROM ?? "",
    secure: (process.env.SMTP_SECURE ?? "").toLowerCase() === "true" || Number(process.env.SMTP_PORT ?? 587) === 465,
    ratePerSec: Number(process.env.SMTP_RATE_PER_SEC ?? 5),
    workerIntervalMs: Number(process.env.EMAIL_WORKER_INTERVAL_MS ?? 5000),
  },
  // Time zone used when an email states a time in words (the calendar invite itself is always in UTC).
  displayTimeZone: process.env.DISPLAY_TIMEZONE ?? "Asia/Kolkata",
  webOrigin: process.env.WEB_ORIGIN ?? "http://localhost:3000",
  port: Number(process.env.API_PORT ?? 4000),
  aiCacheOnly: (process.env.AI_CACHE_ONLY ?? "false").toLowerCase() === "true",
  isProd: process.env.NODE_ENV === "production",
};
