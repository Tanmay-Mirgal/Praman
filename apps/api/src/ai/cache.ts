import { sha256 } from "@praman/shared";
import { LlmCache } from "../db/models";

export const cacheKey = (model: string, system: string, user: string): string =>
  sha256(`${model}\n${system}\n${user}`);

export async function readCache(key: string): Promise<unknown | null> {
  const hit = await LlmCache.findOne({ key }).lean();
  return hit ? hit.response : null;
}

export async function writeCache(key: string, response: unknown): Promise<void> {
  await LlmCache.updateOne({ key }, { $set: { response } }, { upsert: true });
}
