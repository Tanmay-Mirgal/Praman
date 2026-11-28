import OpenAI from "openai";
import type { ZodType } from "zod";
import { config } from "../config";
import { AppError } from "../util/errors";
import { cacheKey, readCache, writeCache } from "./cache";
import { getTenantId } from "../db/context";
import { append } from "../modules/audit/audit";
import { fixtureResponse, type AiTask, type FixtureContext } from "./fixtures";
import { promptHash, type Prompt } from "./prompts";

/**
 * The ONLY gateway to the model. AI is used for: roadmap generation, JD skill suggestions,
 * and mock interview questions / grading.
 * Output is untrusted: always zod-validated, never executed.
 */

export type ChatFn = (prompt: Prompt) => Promise<string>;

let client: OpenAI | null = null;
const defaultChat: ChatFn = async (prompt) => {
  if (!config.nvidiaApiKey) throw new AppError(503, "ai_unavailable", "NVIDIA_API_KEY is not set");
  // A slow model must fail visibly (the UI then offers a retry) instead of hanging the wizard.
  client ??= new OpenAI({ baseURL: "https://integrate.api.nvidia.com/v1", apiKey: config.nvidiaApiKey, timeout: 75_000, maxRetries: 0 });
  const res = await client.chat.completions.create({
    model: config.nvidiaModel,
    temperature: 0,
    messages: [
      { role: "system", content: prompt.system },
      { role: "user", content: prompt.user },
    ],
  });
  return res.choices[0]?.message?.content ?? "";
};

let chat: ChatFn = defaultChat;
let injected = false;
/** Tests inject a mock model; pass null to restore. */
export function setChatFn(fn: ChatFn | null): void {
  chat = fn ?? defaultChat;
  injected = fn !== null;
}

/** True when a real model (or an injected one) can answer. Otherwise the offline template is used and labelled as such. */
export const hasLiveModel = (): boolean => injected || Boolean(config.nvidiaApiKey);

export interface AiResult<T> {
  data: T;
  model: string;
  promptHash: string;
  source: "cache" | "live" | "fixture";
}

function extractJson(raw: string): unknown {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  return JSON.parse(start >= 0 && end > start ? trimmed.slice(start, end + 1) : trimmed);
}

export async function generateJson<T>(
  task: AiTask,
  prompt: Prompt,
  schema: ZodType<T>,
  fixtureCtx: FixtureContext,
): Promise<AiResult<T>> {
  const model = config.nvidiaModel;
  const hash = promptHash(prompt);
  const key = cacheKey(model, prompt.system, prompt.user);
  // Every agent action is logged to the console AND to the tamper-evident audit chain (never code or answers).
  const log = (source: string) => {
    console.log(`[ai] task=${task} model=${model} prompt=${hash.slice(0, 12)} source=${source}`);
    if (getTenantId()) {
      void append(`agent:${task}`, "agent.action", { task, model, promptHash: hash, source }).catch(() => undefined);
    }
  };

  // 1. cache first
  const cached = await readCache(key);
  if (cached !== null) {
    const parsed = schema.safeParse(cached);
    if (parsed.success) {
      log("cache");
      return { data: parsed.data, model, promptHash: hash, source: "cache" };
    }
  }

  // 2. cache-only mode or no model configured: deterministic fixture, never the network
  if (config.aiCacheOnly || !hasLiveModel()) {
    const parsed = schema.safeParse(fixtureResponse(task, fixtureCtx));
    if (!parsed.success) throw new AppError(502, "ai_invalid", "Fixture did not match the expected schema");
    log("fixture");
    return { data: parsed.data, model: `fixture:${model}`, promptHash: hash, source: "fixture" };
  }

  // 3. live call; validate; retry once on invalid output
  let lastError = "unknown";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await chat(prompt);
      const parsed = schema.safeParse(extractJson(raw));
      if (parsed.success) {
        await writeCache(key, parsed.data);
        log("live");
        return { data: parsed.data, model, promptHash: hash, source: "live" };
      }
      lastError = parsed.error.issues.map((i) => i.message).join("; ");
    } catch (err) {
      if (err instanceof AppError) throw err;
      lastError = err instanceof Error ? err.message : "request failed";
    }
  }
  throw new AppError(502, "ai_invalid", `The AI returned an invalid response (${lastError}). Please try again.`);
}
