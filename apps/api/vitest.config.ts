import path from "node:path";
import { defineConfig } from "vitest/config";

// Keep the mongod binary + temp files inside the repo (C: drive may be full on some machines).
const cache = path.resolve(__dirname, "../../.cache");

export default defineConfig({
  test: {
    environment: "node",
    testTimeout: 60_000,
    hookTimeout: 600_000,
    include: ["src/**/*.test.ts"],
    exclude: process.env.AIMOCK_LIVE ? ["node_modules/**"] : ["src/**/*.live.test.ts", "node_modules/**"],
    pool: "forks",
    poolOptions: { forks: { maxForks: 1, minForks: 1 } }, // many parallel mongod instances race on startup
    env: {
      JWT_SECRET: "test-secret",
      GITHUB_CLIENT_ID: "test-client-id", // GitHub itself is faked in tests (tests/fakeGithub.ts)
      GITHUB_CLIENT_SECRET: "test-client-secret",
      AI_CACHE_ONLY: "true",
      // Tests use fake mail transports. A developer's real SMTP settings in .env must never leak into them.
      SMTP_HOST: "", SMTP_FROM: "", SMTP_USER: "", SMTP_PASS: "", EMAIL_TRANSPORT: "",
      // Tests never reach a real provider; they inject fakes. AIMOCK_LIVE=1 (live.test.ts only) uses the real ones.
      ...(process.env.AIMOCK_LIVE ? {} : { NVIDIA_API_KEY: "", RIVA_TTS_FUNCTION_ID: "off", RIVA_ASR_FUNCTION_ID: "off", PISTON_URL: "", PISTON_API_KEY: "", JUDGE0_URL: "" }),
      NODE_ENV: "test",
      MONGOMS_MD5_CHECK: "false",
      MONGOMS_DOWNLOAD_DIR: path.join(cache, "mongodb-binaries"),
      TMP: path.join(cache, "tmp"),
      TEMP: path.join(cache, "tmp"),
      TMPDIR: path.join(cache, "tmp"),
    },
  },
});
