import { SKILL_CATALOG, canonicalLabel, categoryOf } from "./skills";
import type { AchievementKind, SkillCategory } from "./types";

export interface ResumeSuggestions {
  skills: Array<{ name: string; category: SkillCategory }>;
  projects: Array<{ title: string; description: string; skills: string[]; url?: string }>;
  achievements: Array<{ kind: AchievementKind; title: string; description: string; skills: string[] }>;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordRe = (w: string) => new RegExp(`(^|[^a-z0-9+#.])${esc(w.toLowerCase())}($|[^a-z0-9+#])`, "i");

/** Catalog skills mentioned anywhere in `text` (word-boundary match on labels and aliases). */
export function skillsInText(text: string): string[] {
  const hay = text.toLowerCase();
  const found: string[] = [];
  for (const s of SKILL_CATALOG) {
    const names = [s.label, ...(s.aliases ?? [])].filter((n) => n.length > 1);
    if (names.some((n) => wordRe(n).test(hay))) found.push(s.label);
  }
  return found;
}

type Section = "skills" | "projects" | "achievements" | "experience" | "education" | "other";

const HEADINGS: Array<[RegExp, Section]> = [
  [/^(technical\s+|core\s+|key\s+)?(skills?|competenc(y|ies)|expertise)(\s*(&|and|\/)\s*(tools?|technologies|frameworks?))?$|^tech(nical)?\s+stack$|^technologies(\s+used)?$|^tools(\s*(&|and)\s*technologies)?$/i, "skills"],
  [/^(personal\s+|academic\s+|key\s+|selected\s+|notable\s+|major\s+|side\s+)?projects?(\s+(work|experience))?$/i, "projects"],
  [/^(achievements?|awards?(\s*(&|and)\s*(honou?rs|achievements?|recognition))?|honou?rs|certifications?|certificates?|licen[sc]es?(\s*(&|and)\s*certifications?)?|hackathons?|accomplishments?|research(\s+(work|papers?))?|publications?|extra.?curriculars?(\s+activities)?|positions?\s+of\s+responsibility|leadership(\s*(&|and)\s*activities)?|courses?|coursework|competitions?|open.?source(\s+contributions?)?)$/i, "achievements"],
  [/^((work|professional|industry|relevant)\s+)?experience$|^internships?(\s+experience)?$|^employment(\s+history)?$|^work\s+history$/i, "experience"],
  [/^education(al)?(\s+(background|qualifications?))?$|^academics?$|^academic\s+(profile|record)$/i, "education"],
  [/^(summary|professional\s+summary|career\s+objective|objective|profile|about(\s+me)?|contact(\s+(info|information|details))?|references?|languages?|interests?|hobbies|declaration|personal\s+(details|information))$/i, "other"],
];

const BULLET_CHARS = /^\s*[-•*·▪▫●○◦■◆◇➢➤►▸‣⁃–—]\s*/;
const stripBullet = (l: string) => l.replace(BULLET_CHARS, "").replace(/^\d{1,2}[.)]\s+/, "").trim();
const isBullet = (l: string) => BULLET_CHARS.test(l) || /^\s*\d{1,2}[.)]\s+\S/.test(l);

function headingOf(line: string): Section | null {
  const t = line
    .replace(/[:\-–—|_.]+$/g, "")
    .replace(/^[\s_\-–—|•*]+/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!t || t.length > 48 || isBullet(line)) return null;
  // Only treat short, title-like lines as headings: no sentence punctuation, at most five words.
  if (/[,;]/.test(t) || t.split(" ").length > 5) return null;
  for (const [re, sec] of HEADINGS) if (re.test(t)) return sec;
  return null;
}

function kindOf(text: string, heading: string): AchievementKind {
  const t = `${text} ${heading}`.toLowerCase();
  if (/hackathon|hack\s?fest|codeathon|ideathon|smart india/.test(t)) return "hackathon";
  if (/certif|licen[sc]e|coursera|udemy|nptel|edx|udacity|aws\s+(cloud|solutions)|google\s+cloud|azure\s+(fundamentals|developer)/.test(t)) return "certification";
  if (/intern(ship)?\b/.test(t)) return "internship";
  if (/research|publication|paper|journal|conference|ieee|springer/.test(t)) return "research";
  if (/award|winner|won\b|rank|prize|scholar|honou?r|runner.?up|finalist|topper|medal|secured\s+(first|second|third|\d)/.test(t)) return "award";
  return "other";
}

function cleanText(text: string): string {
  return text
    .replace(/\r/g, "")
    .replace(new RegExp(String.fromCharCode(0xa0), "g"), " ")
    .replace(new RegExp(`[${String.fromCharCode(0x200b)}-${String.fromCharCode(0x200d)}${String.fromCharCode(0x2060)}${String.fromCharCode(0xfeff)}]`, "g"), "")
    .replace(new RegExp(String.fromCharCode(0xad), "g"), "")
    // ligatures
    .replace(/ﬀ/g, "ff")
    .replace(/ﬁ/g, "fi")
    .replace(/ﬂ/g, "fl")
    .replace(/ﬃ/g, "ffi")
    .replace(/ﬄ/g, "ffl")
    // A missing-glyph box stands in for punctuation; infer it from its neighbours:
    // "A [] B" -> dash, "CTS[]71" -> hyphen, " []Word" -> "(", "Word[]" -> ")".
    .replace(/(?<=\s)[\uFFFD\u25A1\u25AA\u25AB\uE000-\uF8FF](?=\s)/g, "\u2013")
    .replace(/(?<=[A-Za-z0-9])[\uFFFD\u25A1\u25AA\u25AB\uE000-\uF8FF](?=[A-Za-z0-9])/g, "-")
    .replace(/(?<=^|[\s,;])[\uFFFD\u25A1\u25AA\u25AB\uE000-\uF8FF](?=[A-Za-z0-9])/gm, "(")
    .replace(/[\uFFFD\u25A1\u25AA\u25AB\uE000-\uF8FF]/g, ")")
    // hyphenated line breaks: "joint-\nangle" stays, "implementa-\ntion" is rejoined by the wrap joiner
    .replace(/[ \t]+/g, " ");
}

/** Trims to `max` characters at a sentence (or at least word) boundary so descriptions never end mid-word. */
export function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const sentence = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
  if (sentence > max * 0.5) return cut.slice(0, sentence + 1);
  return `${cut.slice(0, cut.lastIndexOf(" ")).trimEnd()}…`;
}

const TERMINAL = /[.!?:;]["')\]]?$/;

/**
 * PDF text wraps long bullets onto the next line, often without a bullet marker. Re-join those continuation
 * lines so they are not mistaken for new titles.
 */
function joinWrapped(lines: string[]): string[] {
  const out: string[] = [];
  let barrier = true; // a blank line (a visual block break) is never joined across
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      barrier = true;
      continue;
    }
    const prev = barrier ? undefined : out[out.length - 1];
    const startsBullet = isBullet(line);
    const isHeading = headingOf(line) !== null;
    let join = false;
    if (prev !== undefined && !startsBullet && !isHeading && headingOf(prev) === null) {
      const prevIsBullet = isBullet(prev);
      const startsLower = /^[a-z([,;.)\]%&+/-]/.test(line);
      const prevOpen = !TERMINAL.test(prev) && prev.length >= 55; // a full-width line that did not end a sentence
      const prevHyphen = /[a-z]-$/.test(prev);
      // A line starting in lower case always continues; so does a full-width unfinished line, unless the next line
      // looks like a title ("Name | Tech", "Name (2024)") rather than prose.
      if (startsLower || prevHyphen) join = true;
      else if (prevOpen && (prevIsBullet || prev.length >= 80) && !looksLikeTitle(line)) join = true;
    }
    if (join) {
      const p = out[out.length - 1];
      out[out.length - 1] = /[a-z]-$/.test(p) && /^[a-z]/.test(line) ? `${p.slice(0, -1)}${line}` : `${p} ${line}`;
    } else out.push(line);
    barrier = false;
  }
  return out;
}

const DATE_RE = /\b((jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{4}|\d{1,2}\/\d{4}|(19|20)\d{2})\b/i;
const URL_RE = /(https?:\/\/[^\s)|,]+|(?:www\.)?github\.com\/[^\s)|,]+)/i;
const SEPARATOR = /\s+[|–—•·]\s+|\s+-\s+|\s*\|\s*/;

/** "Name | React, Node", "Name (React) — 2024", "Name - link": short, capitalised, no sentence end. */
function looksLikeTitle(line: string): boolean {
  const t = line.trim();
  if (isBullet(t) || t.length === 0 || t.length > 120) return false;
  if (/^[a-z]/.test(t)) return false;
  if (TERMINAL.test(t) && !/\)\.?$/.test(t)) return false;
  if (SEPARATOR.test(t) || /\([^)]{2,60}\)\s*$/.test(t) || DATE_RE.test(t) || URL_RE.test(t)) return true;
  // A short noun phrase on its own line ("Praman Placement Platform")
  return t.split(" ").length <= 9 && !/\b(designed|developed|built|implemented|created|used|using|worked|led|managed|achieved|deployed|integrated)\b/i.test(t);
}


const ROLE_WORDS = /\b(intern(ship)?|engineer|developer|analyst|trainee|associate|manager|lead|member|volunteer|consultant|freelance|ltd|limited|inc|pvt|llp|technologies|systems|labs|solutions|corporation)\b/i;

/** "Node.js · Express.js · MongoDB": a line that is only a list of technologies, not a sentence. */
function isTechLine(line: string): boolean {
  const t = line.replace(/^(tech(nologies)?(\s+used)?|stack|tools|tech stack|built with)\s*:\s*/i, "");
  const toks = t.split(/\s*[·•,|]\s*/).map((x) => x.trim()).filter(Boolean);
  if (toks.length < 3 || TERMINAL.test(t)) return false;
  if (!toks.every((x) => x.length <= 28 && x.split(" ").length <= 3)) return false;
  return toks.filter((x) => skillsInText(x).length > 0).length >= Math.ceil(toks.length * 0.5);
}

interface Block {
  title: string;
  body: string[];
  heading: string;
  url?: string;
  techHint: string;
}

/** Splits "Title | Tech, Tech | link" into the project name and the rest. */
function splitTitle(line: string): { title: string; rest: string; url?: string } {
  let s = line.trim();
  const url = s.match(URL_RE)?.[0];
  s = s.replace(URL_RE, " ").replace(/\b(github|live|demo|link|source code|code|website)\b\s*:?\s*$/i, " ");
  s = s.replace(new RegExp(`\\(?\\b${DATE_RE.source}\\b[^)|]*\\)?`, "ig"), " ").replace(/\s+[-–—]\s*(present|ongoing|current)\b/i, " ");
  const parts = s.split(SEPARATOR).map((p) => p.replace(/^[\s,;:()\-–—]+|[\s,;:()\-–—]+$/g, "")).filter(Boolean);
  let title = parts[0] ?? s.trim();
  let rest = parts.slice(1).join(", ");
  // "Name (React, Node)" — keep the name, move the brackets into the tech hint
  const paren = title.match(/^(.*?)\s*\(([^)]{2,80})\)\s*$/);
  if (paren && paren[1].length >= 2) {
    title = paren[1].trim();
    rest = [paren[2], rest].filter(Boolean).join(", ");
  }
  // "Name: tagline"
  const colon = title.match(/^([^:]{2,60}):\s+(.{5,})$/);
  if (colon && colon[1].split(" ").length <= 6) {
    title = colon[1].trim();
    rest = [colon[2], rest].filter(Boolean).join(", ");
  }
  return { title: title.replace(/\s+/g, " ").slice(0, 100), rest, url };
}

const validTitle = (t: string) =>
  t.length >= 2 &&
  t.length <= 100 &&
  /[A-Za-z]/.test(t) &&
  !/^[a-z]/.test(t) &&
  !/[.!?]$/.test(t.replace(/\)$/, "")) &&
  t.split(" ").length <= 12 &&
  !/^(responsibilities|description|tech(nologies)?|stack|tools|features?)\b/i.test(t);

/**
 * Deterministic, offline extraction of *suggestions* from resume text. Nothing here is saved
 * until the student reviews and confirms it in the wizard.
 */
export function extractFromResume(text: string): ResumeSuggestions {
  const lines = joinWrapped(cleanText(text).split("\n").map((l) => l.trim()));

  const skillNames = new Map<string, SkillCategory>();
  const addSkill = (n: string) => {
    const label = canonicalLabel(n);
    if (label && !skillNames.has(label)) skillNames.set(label, categoryOf(label));
  };

  const projects: Block[] = [];
  const achievements: Block[] = [];
  const evidenceText: string[] = []; // sections where catalog skills count (not education / contact)
  let section: Section = "other";
  let heading = "";
  let current: Block | null = null;

  const startBlock = (target: Block[], line: string): Block => {
    const { title, rest, url } = splitTitle(line);
    const b: Block = { title, body: [], heading, url, techHint: rest };
    target.push(b);
    return b;
  };

  for (const line of lines) {
    const sec = headingOf(line);
    if (sec) {
      section = sec;
      heading = line.replace(/[:\-–—|_.]+$/g, "").trim();
      current = null;
      continue;
    }
    if (section === "skills") {
      evidenceText.push(line);
      // "Languages: Java, Python" style lines; unknown tokens are kept as suggestions too.
      const body = /^[A-Za-z &/+#.()-]{2,32}:/.test(line) ? line.slice(line.indexOf(":") + 1) : line;
      for (const tok of body.split(/[,;|•·/]/).map((t) => stripBullet(t).replace(/\([^)]*\)/g, "").trim())) {
        if (tok.length >= 2 && tok.length <= 28 && /[a-z]/i.test(tok) && tok.split(" ").length <= 3 && !/^(and|etc|others?|basics?|good|strong|knowledge|familiar)\b/i.test(tok)) addSkill(tok);
      }
      continue;
    }
    if (section === "education" || section === "other") continue;

    if (section === "projects") {
      evidenceText.push(line);
      const bullet = isBullet(line);
      if (bullet) {
        // A bullet before any title: the bullet itself is the project when it is short and name-like.
        if (!current) current = startBlock(projects, stripBullet(line));
        else current.body.push(stripBullet(line));
      } else if (current && isTechLine(line)) {
        current.techHint = [current.techHint, line.replace(/^[^:]{2,20}:\s*/, "")].filter(Boolean).join(", ");
      } else if (!current || (current.body.length > 0 && looksLikeTitle(line))) {
        current = startBlock(projects, line);
      } else {
        // description sentence or "Tech stack: ..." line
        const tech = line.match(/^(tech(nologies)?(\s+used)?|stack|tools|built with|tech stack)\s*:\s*(.+)$/i);
        if (tech) current.techHint = [current.techHint, tech[4]].filter(Boolean).join(", ");
        else current.body.push(line);
      }
      continue;
    }

    // achievements and experience: each bullet / short line is its own entry; an unbulleted title may own bullets
    evidenceText.push(line);
    const bullet = isBullet(line);
    if (section === "achievements") {
      const t = stripBullet(line);
      if (!bullet && current && current.body.length === 0 && !looksLikeTitle(t)) {
        current.body.push(t);
      } else {
        current = startBlock(achievements, t);
        current.title = t.slice(0, 160);
        current.techHint = "";
      }
    } else {
      // experience: one entry per role. Unbulleted "role | company | dates" starts it, bullets and a tech line belong to it.
      if (bullet) {
        if (!current) current = startBlock(achievements, stripBullet(line));
        else current.body.push(stripBullet(line));
      } else if (isTechLine(line)) {
        if (current) current.techHint = [current.techHint, line].filter(Boolean).join(", ");
      } else if (!current || (current.body.length > 0 && (DATE_RE.test(line) || SEPARATOR.test(line) || ROLE_WORDS.test(line)))) {
        current = startBlock(achievements, line);
        current.title = line.replace(URL_RE, "").replace(/\s+/g, " ").trim().slice(0, 160);
      } else if (current.body.length === 0 && current.title.length < 140 && (DATE_RE.test(line) || SEPARATOR.test(line) || ROLE_WORDS.test(line) || line.length < 70)) {
        // second header line of the same role (company, location, dates)
        current.title = `${current.title} – ${line}`.replace(/\s+/g, " ").slice(0, 160);
      } else current.body.push(line);
    }
  }

  for (const s of skillsInText(evidenceText.join("\n"))) addSkill(s);

  const outProjects: ResumeSuggestions["projects"] = [];
  const seen = new Set<string>();
  for (const p of projects) {
    if (!validTitle(p.title)) continue;
    const key = p.title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const description = clip(p.body.join(" "), 700);
    // a "project" with neither a description nor a tech hint is almost always a stray heading
    if (!description && !p.techHint) continue;
    const skills = skillsInText(`${p.title} ${p.techHint} ${description}`).slice(0, 10);
    outProjects.push({ title: p.title, description: description || p.techHint, skills, ...(p.url ? { url: p.url } : {}) });
  }

  const outAch: ResumeSuggestions["achievements"] = [];
  for (const a of achievements) {
    const title = a.title.replace(/\s+/g, " ").trim();
    if (title.length < 4 || !/[A-Za-z]{3}/.test(title)) continue;
    const description = clip([...a.body, a.techHint ? `Tech: ${a.techHint}` : ""].join(" "), 600);
    outAch.push({
      kind: a.heading && /experience|employment|intern/i.test(a.heading) ? "internship" : kindOf(`${title} ${description}`, a.heading),
      title: title.slice(0, 160),
      description,
      skills: skillsInText(`${title} ${description}`).slice(0, 6),
    });
  }

  return {
    skills: [...skillNames.entries()].slice(0, 40).map(([name, category]) => ({ name, category })),
    projects: outProjects.slice(0, 8),
    achievements: outAch.slice(0, 10),
  };
}
