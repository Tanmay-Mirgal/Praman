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
  githubCallbackUrl:
    process.env.GITHUB_CALLBACK_URL ?? "http://localhost:4000/api/auth/github/callback",
  nvidiaApiKey: process.env.NVIDIA_API_KEY ?? "",
  nvidiaModel: process.env.NVIDIA_MODEL ?? "meta/llama-3.3-70b-instruct",
  webOrigin: process.env.WEB_ORIGIN ?? "http://localhost:3000",
  port: Number(process.env.API_PORT ?? 4000),
  aiCacheOnly: (process.env.AI_CACHE_ONLY ?? "false").toLowerCase() === "true",
  vivaRetryMinutes: Number(process.env.VIVA_RETRY_MINUTES ?? 60),
  isProd: process.env.NODE_ENV === "production",
};
