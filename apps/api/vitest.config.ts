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
    pool: "forks",
    poolOptions: { forks: { maxForks: 1, minForks: 1 } }, // many parallel mongod instances race on startup
    env: {
      JWT_SECRET: "test-secret",
      AI_CACHE_ONLY: "true",
      NODE_ENV: "test",
      MONGOMS_MD5_CHECK: "false",
      MONGOMS_DOWNLOAD_DIR: path.join(cache, "mongodb-binaries"),
      TMP: path.join(cache, "tmp"),
      TEMP: path.join(cache, "tmp"),
      TMPDIR: path.join(cache, "tmp"),
    },
  },
});
