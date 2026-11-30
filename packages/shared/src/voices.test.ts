import { describe, expect, it } from "vitest";
import { PERSONAS } from "./aimock";
import { DEFAULT_MALE_VOICE, FEMALE_VOICES, MALE_VOICES, voiceForPersona } from "./voices";

const maleIds = MALE_VOICES.map((v) => v.id);
const femaleIds = FEMALE_VOICES.map((v) => v.id);
const ids = [...maleIds, ...femaleIds];

describe("interviewer voices", () => {
  it("offers a curated list of unique voices with a default that is on it", () => {
    expect(maleIds.length).toBeGreaterThanOrEqual(3);
    expect(new Set(ids).size).toBe(ids.length);
    expect(maleIds).toContain(DEFAULT_MALE_VOICE);
  });

  it("every persona speaks with a voice of its own gender and has a matching model", () => {
    for (const p of PERSONAS) {
      expect(p.avatarUrl).toContain(p.gender);
      expect(p.gender === "male" ? maleIds : femaleIds).toContain(voiceForPersona(p.id));
    }
  });

  it("an unknown or retired persona id falls back to the default male voice instead of throwing", () => {
    expect(voiceForPersona("nonexistent")).toBe(DEFAULT_MALE_VOICE);
    expect(voiceForPersona("")).toBe(DEFAULT_MALE_VOICE);
  });

  it("personas that existed before (eng-manager, hr) keep their ids and now have male voices", () => {
    for (const id of ["eng-manager", "hr"]) {
      expect(PERSONAS.some((p) => p.id === id)).toBe(true);
      expect(maleIds).toContain(voiceForPersona(id));
    }
  });
});
