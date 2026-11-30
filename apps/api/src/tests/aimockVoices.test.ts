import { describe, expect, it } from "vitest";
import { FEMALE_VOICES, MALE_VOICES, PERSONAS } from "@praman/shared";
import { PERSONA_VOICES } from "../modules/aimock/speech";

describe("speech configuration", () => {
  it("maps every persona to a curated voice of its own gender and nothing else", () => {
    const male = new Set<string>(MALE_VOICES.map((v) => v.id));
    const female = new Set<string>(FEMALE_VOICES.map((v) => v.id));
    expect(Object.keys(PERSONA_VOICES).sort()).toEqual(PERSONAS.map((p) => p.id).sort());
    for (const p of PERSONAS) expect((p.gender === "male" ? male : female).has(PERSONA_VOICES[p.id])).toBe(true);
  });
});
