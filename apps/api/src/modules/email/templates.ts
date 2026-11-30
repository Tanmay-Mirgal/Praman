/** Fixed server-side email templates. Every dynamic value is escaped; subjects cannot carry line breaks. */

export const SHORTLIST_TEMPLATE = "shortlist_notification";
export const APPEAL_TEMPLATE = "appeal_decision";
/** One job per slot: its templateType is `interview_scheduled:<slotId>`, so a reschedule is a new email, not a duplicate. */
export const INTERVIEW_TEMPLATE = "interview_scheduled";
export const isInterviewTemplate = (t: string): boolean => t === INTERVIEW_TEMPLATE || t.startsWith(`${INTERVIEW_TEMPLATE}:`);

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
/** A header value on one line, at most 200 characters (blocks header injection). */
export const cleanSubject = (s: string): string => s.replace(/[\r\n\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);

export interface ShortlistEmailInput {
  company: string;
  roleTitle: string;
  studentName: string;
  officerName: string;
  note?: string;
  subject?: string;
}

export const defaultShortlistSubject = (company: string, roleTitle: string): string => cleanSubject(`You are shortlisted: ${roleTitle} at ${company}`);

export function renderShortlistEmail(i: ShortlistEmailInput): { subject: string; text: string; html: string } {
  const subject = cleanSubject(i.subject ?? "") || defaultShortlistSubject(i.company, i.roleTitle);
  const note = (i.note ?? "").trim().slice(0, 1000);
  const lines = [
    `Hi ${i.studentName},`,
    "",
    `Congratulations! You have been shortlisted for ${i.roleTitle} at ${i.company}.`,
    ...(note ? ["", note] : []),
    "",
    "Your placement officer will share the interview schedule soon. You can also check it on Praman.",
    "",
    `${i.officerName}`,
    "Placement Cell",
  ];
  const html =
    `<p>Hi ${escapeHtml(i.studentName)},</p>` +
    `<p>Congratulations! You have been shortlisted for <strong>${escapeHtml(i.roleTitle)}</strong> at <strong>${escapeHtml(i.company)}</strong>.</p>` +
    (note ? `<p>${escapeHtml(note).replace(/\n/g, "<br>")}</p>` : "") +
    `<p>Your placement officer will share the interview schedule soon. You can also check it on Praman.</p>` +
    `<p>${escapeHtml(i.officerName)}<br>Placement Cell</p>`;
  return { subject, text: lines.join("\n"), html };
}

export interface AppealEmailInput {
  company: string;
  roleTitle: string;
  studentName: string;
  officerName: string;
  accepted: boolean;
  note?: string;
}

export function renderAppealEmail(i: AppealEmailInput): { subject: string; text: string; html: string } {
  const outcome = i.accepted ? "accepted" : "not accepted";
  const subject = cleanSubject(`Your appeal for ${i.roleTitle} at ${i.company} was ${outcome}`);
  const note = (i.note ?? "").trim().slice(0, 500);
  const next = i.accepted ? "You can now apply to this drive on Praman." : "The drive's requirement still applies to you.";
  const lines = [`Hi ${i.studentName},`, "", `Your appeal for ${i.roleTitle} at ${i.company} was ${outcome}.`, ...(note ? ["", `Note from your placement officer: ${note}`] : []), "", next, "", i.officerName, "Placement Cell"];
  const html =
    `<p>Hi ${escapeHtml(i.studentName)},</p>` +
    `<p>Your appeal for <strong>${escapeHtml(i.roleTitle)}</strong> at <strong>${escapeHtml(i.company)}</strong> was <strong>${outcome}</strong>.</p>` +
    (note ? `<p>Note from your placement officer: ${escapeHtml(note).replace(/\n/g, "<br>")}</p>` : "") +
    `<p>${next}</p><p>${escapeHtml(i.officerName)}<br>Placement Cell</p>`;
  return { subject, text: lines.join("\n"), html };
}

export interface InterviewEmailInput {
  company: string;
  roleTitle: string;
  studentName: string;
  officerName: string;
  start: Date;
  end: Date;
  interviewer?: string;
  meetingUrl?: string;
  googleCalendarUrl: string;
  timeZone: string;
  rescheduled?: boolean;
}

/** "Tuesday, 1 December 2026, 3:00 pm to 3:30 pm (Asia/Kolkata)". The attached invite itself is in UTC and shows in each person's own zone. */
export function formatInterviewTime(start: Date, end: Date, timeZone: string): string {
  const day = new Intl.DateTimeFormat("en-IN", { dateStyle: "full", timeZone }).format(start);
  const time = new Intl.DateTimeFormat("en-IN", { timeStyle: "short", timeZone });
  return `${day}, ${time.format(start)} to ${time.format(end)} (${timeZone})`;
}

export function renderInterviewEmail(i: InterviewEmailInput): { subject: string; text: string; html: string } {
  const subject = cleanSubject(`${i.rescheduled ? "Interview rescheduled" : "Interview scheduled"}: ${i.roleTitle} at ${i.company}`);
  const when = formatInterviewTime(i.start, i.end, i.timeZone);
  const lead = i.rescheduled ? "Your interview time has changed." : "Your interview has been scheduled.";
  const lines = [
    `Hi ${i.studentName},`,
    "",
    `${lead} ${i.roleTitle} at ${i.company}`,
    `When: ${when}`,
    ...(i.interviewer ? [`Interviewer: ${i.interviewer}`] : []),
    ...(i.meetingUrl ? [`Join link: ${i.meetingUrl}`] : ["The joining link will be shared with you before the interview."]),
    "",
    "A calendar invite is attached; open it to add the interview to your calendar with reminders.",
    `Add to Google Calendar: ${i.googleCalendarUrl}`,
    "You can also see it under Calendar on Praman.",
    "",
    i.officerName,
    "Placement Cell",
  ];
  const html =
    `<p>Hi ${escapeHtml(i.studentName)},</p>` +
    `<p>${lead} <strong>${escapeHtml(i.roleTitle)}</strong> at <strong>${escapeHtml(i.company)}</strong></p>` +
    `<p><strong>When:</strong> ${escapeHtml(when)}` +
    (i.interviewer ? `<br><strong>Interviewer:</strong> ${escapeHtml(i.interviewer)}` : "") +
    `</p>` +
    (i.meetingUrl ? `<p><a href="${escapeHtml(i.meetingUrl)}">Join the interview</a><br>${escapeHtml(i.meetingUrl)}</p>` : `<p>The joining link will be shared with you before the interview.</p>`) +
    `<p>A calendar invite is attached; open it to add the interview to your calendar with reminders.<br><a href="${escapeHtml(i.googleCalendarUrl)}">Add to Google Calendar</a></p>` +
    `<p>You can also see it under Calendar on Praman.</p>` +
    `<p>${escapeHtml(i.officerName)}<br>Placement Cell</p>`;
  return { subject, text: lines.join("\n"), html };
}
