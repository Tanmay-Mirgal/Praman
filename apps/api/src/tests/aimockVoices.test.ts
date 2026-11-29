import { describe, expect, it } from "vitest";
import { MALE_VOICES, PERSONAS } from "@praman/shared";
import { PERSONA_VOICES } from "../modules/aimock/speech";

describe("speech configuration", () => {
  it("maps every persona to a voice from the curated male list and nothing else", () => {
    const allowed = new Set<string>(MALE_VOICES.map((v) => v.id));
    expect(Object.keys(PERSONA_VOICES).sort()).toEqual(PERSONAS.map((p) => p.id).sort());
    for (const v of Object.values(PERSONA_VOICES)) expect(allowed.has(v)).toBe(true);
  });
});
