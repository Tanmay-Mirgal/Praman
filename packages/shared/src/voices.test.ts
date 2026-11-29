import { describe, expect, it } from "vitest";
import { PERSONAS } from "./aimock";
import { DEFAULT_MALE_VOICE, MALE_VOICES, voiceForPersona } from "./voices";

const ids = MALE_VOICES.map((v) => v.id);

describe("interviewer voices", () => {
  it("offers a curated list of unique voices with a default that is on it", () => {
    expect(ids.length).toBeGreaterThanOrEqual(3);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(DEFAULT_MALE_VOICE);
  });

  it("every interviewer persona is male and speaks with a voice from the list", () => {
    for (const p of PERSONAS) {
      expect(p.gender).toBe("male");
      expect(ids).toContain(voiceForPersona(p.id));
    }
  });

  it("an unknown or retired persona id falls back to the default male voice instead of throwing", () => {
    expect(voiceForPersona("nonexistent")).toBe(DEFAULT_MALE_VOICE);
    expect(voiceForPersona("")).toBe(DEFAULT_MALE_VOICE);
  });

  it("personas that existed before (eng-manager, hr) keep their ids and now have male voices", () => {
    for (const id of ["eng-manager", "hr"]) {
      expect(PERSONAS.some((p) => p.id === id)).toBe(true);
      expect(ids).toContain(voiceForPersona(id));
    }
  });
});
