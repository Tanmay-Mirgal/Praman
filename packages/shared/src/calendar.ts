/**
 * Calendar helpers for interviews: ICS text (RFC 5545), the "Add to Google Calendar" link, the month grid the student
 * calendar draws, and the rule for when the Join button is live. Pure and browser-safe (no node imports).
 */

export interface CalendarEvent {
  /** Stable per application, so a rescheduled interview updates the same calendar event instead of adding a second one. */
  uid: string;
  title: string;
  start: Date | string;
  end: Date | string;
  description?: string;
  location?: string;
  url?: string;
  organizer?: { name?: string; email: string };
  attendee?: { name?: string; email: string };
  /** Bump on every reschedule (calendars ignore an update whose sequence is not higher). */
  sequence?: number;
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** 20261201T093000Z */
export function icsUtc(d: Date | string): string {
  const t = new Date(d);
  return `${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}T${pad(t.getUTCHours())}${pad(t.getUTCMinutes())}${pad(t.getUTCSeconds())}Z`;
}

/** ICS TEXT values: backslash, semicolon, comma and line breaks are escaped. */
export const icsEscape = (s: string): string => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n|\r|\n/g, "\\n");

/** Parameter values sit in double quotes, so quotes and control characters are dropped. */
const icsParam = (s: string): string => s.replace(/["\r\n]/g, "").trim();

/** Lines longer than 75 octets are folded: CRLF plus one space. Splits never fall inside a UTF-8 character. */
export function icsFold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  let limit = 75;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (bytes + n > limit) {
      out.push(cur);
      cur = "";
      bytes = 0;
      limit = 74; // continuation lines start with a space
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

/** Reminders: one day and fifteen minutes before. Calendars apply them when the event is imported. */
const ALARMS: Array<[string, string]> = [
  ["-P1D", "Interview tomorrow"],
  ["-PT15M", "Interview starts in 15 minutes"],
];

export function buildIcs(events: CalendarEvent[], opts: { method?: "PUBLISH" | "REQUEST"; now?: Date } = {}): string {
  const method = opts.method ?? "PUBLISH";
  const stamp = icsUtc(opts.now ?? new Date());
  const lines: string[] = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Praman//Placement Interviews//EN", "CALSCALE:GREGORIAN", `METHOD:${method}`];
  for (const e of events) {
    lines.push("BEGIN:VEVENT", `UID:${e.uid}`, `DTSTAMP:${stamp}`, `DTSTART:${icsUtc(e.start)}`, `DTEND:${icsUtc(e.end)}`, `SEQUENCE:${e.sequence ?? 0}`, `SUMMARY:${icsEscape(e.title)}`);
    if (e.description) lines.push(`DESCRIPTION:${icsEscape(e.description)}`);
    if (e.location) lines.push(`LOCATION:${icsEscape(e.location)}`);
    if (e.url) lines.push(`URL:${e.url}`);
    if (e.organizer) lines.push(`ORGANIZER;CN="${icsParam(e.organizer.name ?? e.organizer.email)}":mailto:${e.organizer.email}`);
    if (e.attendee) lines.push(`ATTENDEE;CN="${icsParam(e.attendee.name ?? e.attendee.email)}";ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:mailto:${e.attendee.email}`);
    lines.push("STATUS:CONFIRMED", "TRANSP:OPAQUE");
    for (const [trigger, text] of ALARMS) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsEscape(text)}`, `TRIGGER:${trigger}`, "END:VALARM");
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(icsFold).join("\r\n") + "\r\n";
}

/** One-click "add to my Google Calendar". Google applies the person's own default reminders to events added this way. */
export function googleCalendarUrl(e: Pick<CalendarEvent, "title" | "start" | "end" | "description" | "location">): string {
  const p = new URLSearchParams({ action: "TEMPLATE", text: e.title, dates: `${icsUtc(e.start)}/${icsUtc(e.end)}` });
  if (e.description) p.set("details", e.description);
  if (e.location) p.set("location", e.location);
  return `https://calendar.google.com/calendar/render?${p.toString()}`;
}

// ---------------------------------------------------------------- month view

/** Local calendar day as YYYY-MM-DD (the key the calendar groups interviews by). */
export const dayKey = (d: Date | string): string => {
  const t = new Date(d);
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
};

export interface GridDay {
  date: Date;
  key: string;
  inMonth: boolean;
}

/** Six weeks of seven days, Monday first, covering the month (`month` is 0-11). Dates are local midnight. */
export function monthGrid(year: number, month: number): GridDay[][] {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7; // Monday = 0
  const rows: GridDay[][] = [];
  for (let w = 0; w < 6; w++) {
    const row: GridDay[] = [];
    for (let d = 0; d < 7; d++) {
      const date = new Date(year, month, 1 - offset + w * 7 + d);
      row.push({ date, key: dayKey(date), inMonth: date.getMonth() === month });
    }
    rows.push(row);
  }
  return rows;
}

// ---------------------------------------------------------------- join button

export const JOIN_LEAD_MINUTES = 15;

/** The Join button is live from 15 minutes before the start until the interview ends. */
export function joinWindow(start: Date | string, end: Date | string, now: Date = new Date(), leadMinutes = JOIN_LEAD_MINUTES): { state: "early" | "open" | "ended"; opensAt: Date } {
  const s = new Date(start).getTime();
  const e = new Date(end).getTime();
  const opensAt = new Date(s - leadMinutes * 60_000);
  const t = now.getTime();
  return { state: t >= e ? "ended" : t >= opensAt.getTime() ? "open" : "early", opensAt };
}
