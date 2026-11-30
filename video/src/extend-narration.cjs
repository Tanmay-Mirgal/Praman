// One-off helper: appends detail sentences to scene narration in script.json and prints the word count.
const fs = require("fs");
const p = require("path").join(__dirname, "..", "script.json");
const j = JSON.parse(fs.readFileSync(p, "utf8"));
const add = {
  s02: " Notice what is missing: no scores out of nowhere, no black boxes. The promise on this page is the promise the product keeps.",
  s03: " Below the readiness ring, his next best actions are ranked by impact, so a student always knows the single most useful thing to do this week.",
  s05: " The link carries only what he chooses to share, and it can be revoked at any time. For a recruiter, it replaces a pile of unchecked pdf claims with one page they can trust.",
  s06: " A company asking for Node and PostgreSQL, for example, shows his gap as one clear line, and that line feeds straight back into his roadmap.",
  s08: " Questions are generated in batches from his declared skills and projects, and each answer is checked against a stored key. The timer is visible, the pace is realistic, and the first challenge is ready before the later ones finish generating.",
  s09: " He sees which test cases passed, which failed, and why. If the sandbox is not configured, the platform says so honestly, and the round can be skipped. Praman never fakes a result.",
  s10: " Recording is opt in, so he can review his own delivery later. Speech is handled by NVIDIA Riva, and the interviewer's lips follow the audio in real time.",
  s11: " The report ends with a verdict and the three highest value things to practise next, and the trend chart shows whether his scores are climbing across attempts.",
  s12: " From here the officer moves to drives, students, sign-offs, cohort analytics and reports, all scoped to this college only.",
  s14: " Every approval is stamped with who confirmed it and when, and it appears instantly in the student's proof drawer. An expired confirmation drops out of verified automatically, so no one has to chase old approvals.",
  s15: " Everything is computed from verified data, not self reported numbers, so the heatmap is a picture the officer can defend in front of a principal or a recruiter.",
};
for (const s of j.scenes) if (add[s.id] && !s.narration.includes(add[s.id])) s.narration += add[s.id];
fs.writeFileSync(p, JSON.stringify(j, null, 2));
let t = 0;
for (const s of j.scenes) t += s.narration.split(/\s+/).length;
console.log("words", t, "minutes@150wpm", (t / 150).toFixed(2));
