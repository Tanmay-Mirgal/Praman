import { z } from "zod";
import { ACHIEVEMENT_KINDS, canonicalLabel, categoryOf, clip, extractFromResume, normSkill, sha256, skillsInText, type ResumeSuggestions } from "@praman/shared";
import { config } from "../../config";
import { generateJson, hasLiveModel } from "../../ai/nvidia";
import { resumePrompt } from "../../ai/prompts";

const str = z.string().catch("");
const aiSchema = z.object({
  skills: z.array(z.string()).catch([]),
  projects: z.array(z.object({ title: str, description: str, technologies: z.array(z.string()).catch([]), url: str.optional() })).catch([]),
  achievements: z.array(z.object({ kind: str, title: str, description: str.optional().catch("") })).catch([]),
});

type AiOut = z.infer<typeof aiSchema>;

export interface ParsedResume extends ResumeSuggestions {
  /** "ai" = read by the model and checked against the text; "rules" = deterministic offline reader. */
  source: "ai" | "rules";
}

const flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9+#]+/g, "");

/**
 * Grounding: anything the model returns must be traceable to the resume text. A project title or skill that does
 * not appear in the text is dropped, so a hallucinated entry can never reach the profile.
 */
function ground(ai: z.infer<typeof aiSchema>, text: string): ResumeSuggestions {
  const hay = flat(text);
  const inText = new Set(skillsInText(text));
  const seen = new Set<string>();
  const skills = new Map<string, ResumeSuggestions["skills"][number]>();
  const addSkill = (raw: string) => {
    const name = canonicalLabel(raw.trim());
    if (!name || name.length > 28 || skills.has(name) || !/[a-z]/i.test(name)) return;
    if (!hay.includes(flat(raw)) && !hay.includes(flat(name)) && !inText.has(name)) return;
    skills.set(name, { name, category: categoryOf(name) });
  };
  ai.skills.forEach(addSkill);

  const projects: ResumeSuggestions["projects"] = [];
  for (const p of ai.projects) {
    const title = p.title.replace(/\s+/g, " ").trim().slice(0, 100);
    if (title.length < 2 || !hay.includes(flat(title))) continue;
    const k = flat(title);
    if (seen.has(k)) continue;
    seen.add(k);
    const description = clip(p.description, 700);
    const techs = p.technologies.filter((t) => hay.includes(flat(t)));
    techs.forEach(addSkill);
    const host = p.url ? p.url.replace(/^https?:\/\//, "").split("/")[0] : "";
    const url = p.url && host && text.includes(host) ? p.url : undefined;
    projects.push({
      title,
      description,
      skills: [...new Set([...techs.map((t) => canonicalLabel(t)), ...skillsInText(`${title} ${description}`)])].slice(0, 10),
      ...(url ? { url } : {}),
    });
  }

  const kinds = new Set<string>(ACHIEVEMENT_KINDS);
  const achievements: ResumeSuggestions["achievements"] = [];
  for (const a of ai.achievements) {
    const title = a.title.replace(/\s+/g, " ").trim().slice(0, 160);
    if (title.length < 4) continue;
    // titles are short quotations from the resume: accept when most words appear in the text
    const words = title.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
    const hit = words.filter((w) => hay.includes(flat(w))).length;
    if (words.length && hit / words.length < 0.7) continue;
    achievements.push({
      kind: (kinds.has(a.kind) ? a.kind : "other") as ResumeSuggestions["achievements"][number]["kind"],
      title,
      description: clip(a.description ?? "", 500),
      skills: skillsInText(`${title} ${a.description ?? ""}`).slice(0, 6),
    });
  }
  for (const p of projects) p.skills.forEach(addSkill);
  return { skills: [...skills.values()].slice(0, 40), projects: projects.slice(0, 8), achievements: achievements.slice(0, 10) };
}

const inflight = new Map<string, Promise<ParsedResume>>();
const finished = new Map<string, ParsedResume>();
const modeKey = (text: string) => sha256((config.aiCacheOnly || !hasLiveModel() ? "rules:" : "ai:") + text);

/**
 * Parses resume text into suggestions. Uses the model when one is configured (validated and grounded in the text)
 * and falls back to the deterministic reader when the model is unavailable or fails. Concurrent calls for the same
 * text share one request, so the upload warm-up and the wizard steps never double-call the model.
 */
export function parseResume(text: string): Promise<ParsedResume> {
  const offline = config.aiCacheOnly || !hasLiveModel();
  const key = modeKey(text);
  const running = inflight.get(key);
  if (running) return running;
  const p = (async (): Promise<ParsedResume> => {
    const rules = extractFromResume(text);
    if (offline) return { ...rules, source: "rules" };
    try {
      const res = await generateJson("resume", resumePrompt(text), aiSchema as z.ZodType<AiOut>, { resumeText: text });
      const grounded = ground(res.data, text);
      // Nothing usable from the model: the deterministic reader is the safer answer.
      if (!grounded.projects.length && !grounded.achievements.length && (rules.projects.length || rules.achievements.length)) return { ...rules, source: "rules" };
      const have = new Set(grounded.skills.map((s) => normSkill(s.name)));
      for (const s of rules.skills) if (!have.has(normSkill(s.name))) grounded.skills.push(s);
      grounded.skills = grounded.skills.slice(0, 40);
      return { ...grounded, source: "ai" };
    } catch (e) {
      console.warn("[resume] AI parse failed, using rules:", e instanceof Error ? e.message : e);
      return { ...rules, source: "rules" };
    }
  })().then((r) => {
    if (finished.size > 200) finished.clear();
    finished.set(key, r);
    inflight.delete(key);
    return r;
  });
  inflight.set(key, p);
  return p;
}

export interface QuickResume extends ParsedResume {
  /** True while the model is still reading the resume; the lists shown are the instant offline reading. */
  pending: boolean;
}

/**
 * Never makes the caller wait for the model. Returns the instant offline reading right away; if a model is configured,
 * it is started in the background and the finished result is returned on a later call (the wizard polls while pending).
 */
export function quickResume(text: string): QuickResume {
  const rules = extractFromResume(text);
  if (config.aiCacheOnly || !hasLiveModel()) return { ...rules, source: "rules", pending: false };
  const done = finished.get(modeKey(text));
  if (done) return { ...done, pending: false };
  void parseResume(text).catch(() => undefined);
  return { ...rules, source: "rules", pending: true };
}
