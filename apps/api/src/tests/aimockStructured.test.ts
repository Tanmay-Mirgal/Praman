import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { generatedQuestionSchema, interviewEvaluationSchema } from "@praman/shared";
import { llmJson, resetStructuredMode, retryWithBackoff, setLlmDriver, structuredMode, type LlmRequest } from "../modules/aimock/llm";
import { ANSWER_CHECK_JSON_SCHEMA, APTITUDE_BATCH_JSON_SCHEMA, INTERVIEW_EVAL_JSON_SCHEMA } from "../modules/aimock/schemas";
import { AppError } from "../util/errors";

const out = z.object({ a: z.number() });
const schemaArg = { name: "demo", schema: { type: "object", properties: { a: { type: "number" } }, required: ["a"] } };

function driver(reply: (req: LlmRequest, call: number) => string | Error) {
  const seen: LlmRequest[] = [];
  setLlmDriver({
    async complete(req) {
      seen.push(req);
      const r = reply(req, seen.length);
      if (r instanceof Error) throw r;
      return r;
    },
    async *stream() {
      yield "";
    },
  });
  return seen;
}

beforeEach(() => resetStructuredMode());
afterEach(() => setLlmDriver(null));

describe("NIM structured output gateway", () => {
  it("sends response_format json_schema when a schema is supplied", async () => {
    const seen = driver(() => '{"a":1}');
    const r = await llmJson("aptitude", { system: "s", user: "u", jsonSchema: schemaArg }, out);
    expect(r.data).toEqual({ a: 1 });
    expect(seen[0].structured).toBe("json_schema");
    expect(seen[0].jsonSchema?.name).toBe("demo");
    expect(r.structured).toBe("json_schema");
  });

  it("falls back to nvext then to prompt-only when the provider rejects the schema, and remembers the mode", async () => {
    const seen = driver((req) => {
      if (req.structured === "json_schema") return new Error("400 response_format is not supported by this model");
      if (req.structured === "nvext") return new Error("400 guided_json unsupported");
      return '{"a":2}';
    });
    const r = await llmJson("aptitude", { system: "s", user: "u", jsonSchema: schemaArg }, out);
    expect(seen.map((s) => s.structured)).toEqual(["json_schema", "nvext", "prompt"]);
    expect(r.data).toEqual({ a: 2 });
    expect(r.structured).toBe("prompt");
    expect(structuredMode()).toBe("prompt");

    seen.length = 0;
    await llmJson("aptitude", { system: "s", user: "u", jsonSchema: schemaArg }, out);
    expect(seen.map((s) => s.structured)).toEqual(["prompt"]);
  });

  it("strips fences and think blocks before validation", async () => {
    driver((_r, call) => (call === 1 ? '```json\n{"a":3}\n```' : '<think>maybe {x}</think>{"a":4}'));
    expect((await llmJson("aptitude", { system: "s", user: "u" }, out)).data).toEqual({ a: 3 });
    expect((await llmJson("aptitude", { system: "s", user: "u" }, out)).data).toEqual({ a: 4 });
  });

  it("a zod failure retries once with the error text, then throws ai_failed 502", async () => {
    const seen = driver(() => '{"a":"not a number"}');
    const err = await llmJson("aptitude", { system: "s", user: "u" }, out).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe("ai_failed");
    expect(err.status).toBe(502);
    expect(seen).toHaveLength(2);
    expect(seen[1].user).toContain("rejected");
  });
});

describe("retryWithBackoff", () => {
  it("waits 500 then 1000 ms and gives up after 2 retries with the last error", async () => {
    const delays: number[] = [];
    let calls = 0;
    const err = await retryWithBackoff(
      async (attempt) => {
        calls++;
        throw new Error(`boom ${attempt}`);
      },
      { retries: 2, baseMs: 500, sleep: async (ms) => void delays.push(ms) },
    ).catch((e) => e);
    expect(calls).toBe(3);
    expect(delays).toEqual([500, 1000]);
    expect(err.message).toBe("boom 2");
  });

  it("returns as soon as an attempt succeeds", async () => {
    const delays: number[] = [];
    const r = await retryWithBackoff(async (a) => (a < 1 ? Promise.reject(new Error("x")) : "ok"), { retries: 2, baseMs: 10, sleep: async (ms) => void delays.push(ms) });
    expect(r).toBe("ok");
    expect(delays).toEqual([10]);
  });
});

describe("JSON schemas mirror their zod schemas", () => {
  const required = (shape: Record<string, z.ZodTypeAny>) => Object.entries(shape).filter(([, v]) => !v.isOptional()).map(([k]) => k).sort();
  it("aptitude batch question items list exactly the required keys", () => {
    const items = (APTITUDE_BATCH_JSON_SCHEMA.schema as { properties: { questions: { items: { required: string[]; properties: Record<string, unknown> } } } }).properties.questions.items;
    expect([...items.required].sort()).toEqual(required(generatedQuestionSchema.shape));
    expect(Object.keys(items.properties)).toEqual(expect.arrayContaining(Object.keys(generatedQuestionSchema.shape)));
  });
  it("interview evaluation lists exactly the required top-level keys", () => {
    expect([...(INTERVIEW_EVAL_JSON_SCHEMA.schema as { required: string[] }).required].sort()).toEqual(required(interviewEvaluationSchema.shape));
  });
  it("answer check requires quality and note", () => {
    expect([...(ANSWER_CHECK_JSON_SCHEMA.schema as { required: string[] }).required].sort()).toEqual(["note", "quality"]);
  });
});
