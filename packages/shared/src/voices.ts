/**
 * The interviewer's voices. Curated on purpose: only natural, professional male voices from the hosted Magpie TTS model
 * (these three were verified working; add another only after checking it against the live voice list).
 */
export const MALE_VOICES = [
  { id: "Magpie-Multilingual.EN-US.Jason", label: "Jason" },
  { id: "Magpie-Multilingual.EN-US.Ray", label: "Ray" },
  { id: "Magpie-Multilingual.EN-US.Leo.Calm", label: "Leo (calm)" },
] as const;

/** Female Magpie voices. Names follow the hosted Magpie-Multilingual EN-US catalogue; check them against the live voice list before relying on them. */
export const FEMALE_VOICES = [
  { id: "Magpie-Multilingual.EN-US.Aria", label: "Aria" },
  { id: "Magpie-Multilingual.EN-US.Mia", label: "Mia" },
  { id: "Magpie-Multilingual.EN-US.Sofia", label: "Sofia" },
] as const;

export const DEFAULT_MALE_VOICE: string = MALE_VOICES[0].id;
export const DEFAULT_FEMALE_VOICE: string = FEMALE_VOICES[0].id;

const BY_PERSONA: Record<string, string> = {
  "senior-swe": "Magpie-Multilingual.EN-US.Jason",
  "eng-manager": "Magpie-Multilingual.EN-US.Jason",
  "tech-recruiter": "Magpie-Multilingual.EN-US.Ray",
  hr: "Magpie-Multilingual.EN-US.Leo.Calm",
  "ai-specialist": "Magpie-Multilingual.EN-US.Leo.Calm",
  "senior-swe-f": "Magpie-Multilingual.EN-US.Aria",
  "tech-recruiter-f": "Magpie-Multilingual.EN-US.Mia",
};

/** Unknown or retired persona ids (an old saved session) get the default voice rather than an error. */
export const voiceForPersona = (personaId: string): string => BY_PERSONA[personaId] ?? DEFAULT_MALE_VOICE;
