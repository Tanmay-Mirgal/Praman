/**
 * The interviewer's voices. Curated on purpose: only natural, professional male voices from the hosted Magpie TTS model
 * (these three were verified working; add another only after checking it against the live voice list).
 */
export const MALE_VOICES = [
  { id: "Magpie-Multilingual.EN-US.Jason", label: "Jason" },
  { id: "Magpie-Multilingual.EN-US.Ray", label: "Ray" },
  { id: "Magpie-Multilingual.EN-US.Leo.Calm", label: "Leo (calm)" },
] as const;

export const DEFAULT_MALE_VOICE: string = MALE_VOICES[0].id;

const BY_PERSONA: Record<string, string> = {
  "senior-swe": "Magpie-Multilingual.EN-US.Jason",
  "eng-manager": "Magpie-Multilingual.EN-US.Jason",
  "tech-recruiter": "Magpie-Multilingual.EN-US.Ray",
  hr: "Magpie-Multilingual.EN-US.Leo.Calm",
  "ai-specialist": "Magpie-Multilingual.EN-US.Leo.Calm",
};

/** Unknown or retired persona ids (an old saved session) get the default voice rather than an error. */
export const voiceForPersona = (personaId: string): string => BY_PERSONA[personaId] ?? DEFAULT_MALE_VOICE;
