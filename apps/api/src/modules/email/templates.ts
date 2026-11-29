/** Fixed server-side email templates. Every dynamic value is escaped; subjects cannot carry line breaks. */

export const SHORTLIST_TEMPLATE = "shortlist_notification";
export const APPEAL_TEMPLATE = "appeal_decision";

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
