import { z } from "zod";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const Action = z.discriminatedUnion("type", [
  z.object({ type: z.literal("goto"), url: z.string() }),
  z.object({ type: z.literal("click"), text: z.string().optional(), selector: z.string().optional() }),
  z.object({ type: z.literal("type"), selector: z.string(), text: z.string() }),
  z.object({ type: z.literal("scroll"), by: z.number() }),
  z.object({ type: z.literal("hover"), text: z.string().optional(), selector: z.string().optional() }),
  z.object({ type: z.literal("key"), key: z.string() }),
  z.object({ type: z.literal("hold"), ms: z.number() }),
  z.object({ type: z.literal("wait"), selector: z.string(), timeoutMs: z.number().default(20000) }),
  z.object({ type: z.literal("editor"), text: z.string() }),
  z.object({ type: z.literal("paste"), selector: z.string(), text: z.string() }),
]);
export type Action = z.infer<typeof Action>;

export const Scene = z.object({
  id: z.string(),
  kind: z.enum(["card", "browser"]),
  role: z.enum(["none", "student", "officer"]),
  headed: z.boolean().optional(),
  anon: z.boolean().optional(),
  scaleHolds: z.boolean().optional(),
  minSec: z.number().optional(),
  recordSec: z.number().optional(),
  voice: z.string().optional(),
  rate: z.string().optional(),
  speaker: z.string().optional(),
  narration: z.string(),
  lowerThird: z.object({ title: z.string(), label: z.string() }).optional(),
  cards: z.array(z.string()).optional(),
  actions: z.array(Action),
  highlights: z.array(z.object({ selector: z.string(), atMs: z.number(), durMs: z.number() })).optional(),
});
export type Scene = z.infer<typeof Scene>;

export const Script = z.object({ voice: z.string(), rate: z.string().default("+0%"), scenes: z.array(Scene) });
export type Script = z.infer<typeof Script>;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const paths = { root, audio: path.join(root, "audio"), raw: path.join(root, "raw"), out: path.join(root, "out"), cache: path.join(root, ".cache") };

export function loadScript(): Script {
  return Script.parse(JSON.parse(readFileSync(path.join(root, "script.json"), "utf8")));
}
