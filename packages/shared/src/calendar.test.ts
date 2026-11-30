import { describe, expect, it } from "vitest";
import { buildIcs, dayKey, googleCalendarUrl, icsEscape, icsFold, icsUtc, joinWindow, monthGrid } from "./calendar";
import { applicationPlacement, studentPlacement } from "./placement";
import { meetingUrlSchema, offerBodySchema } from "./schemas";

const ev = { uid: "application-1@praman", title: "Interview: Acme, Backend; round 1", start: "2026-12-01T09:30:00.000Z", end: "2026-12-01T10:00:00.000Z" };

describe("ICS", () => {
  it("formats UTC times and escapes text", () => {
    expect(icsUtc("2026-12-01T09:30:00.000Z")).toBe("20261201T093000Z");
    expect(icsEscape("a,b;c\\d\nnext")).toBe("a\\,b\\;c\\\\d\\nnext");
  });

  it("builds an event with CRLF endings, a stable UID, a sequence and two reminders", () => {
    const ics = buildIcs([{ ...ev, sequence: 2, location: "https://meet.example.com/x", description: "Line1\nLine2" }], { method: "REQUEST", now: new Date("2026-11-30T00:00:00Z") });
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("METHOD:REQUEST\r\n");
    expect(ics).toContain("UID:application-1@praman\r\n");
    expect(ics).toContain("SEQUENCE:2\r\n");
    expect(ics).toContain("DTSTART:20261201T093000Z\r\n");
    expect(ics).toContain("SUMMARY:Interview: Acme\\, Backend\\; round 1\r\n");
    expect(ics).toContain("DESCRIPTION:Line1\\nLine2\r\n");
    expect(ics.match(/BEGIN:VALARM/g)).toHaveLength(2);
    expect(ics).toContain("TRIGGER:-P1D");
    expect(ics).toContain("TRIGGER:-PT15M");
    expect(ics.includes("\n") && !ics.replace(/\r\n/g, "").includes("\n")).toBe(true); // no bare line feeds
  });

  it("cannot be split into extra properties by hostile text", () => {
    const ics = buildIcs([{ ...ev, title: "x\r\nATTENDEE:mailto:evil@x.test", attendee: { name: 'Ann"\r\nX:y', email: "ann@x.test" } }]);
    expect(ics).not.toMatch(/\r\nATTENDEE:mailto:evil/);
    expect(ics).not.toMatch(/\r\nX:y/);
  });

  it("folds long lines at 75 octets without breaking a character", () => {
    const line = "DESCRIPTION:" + "é".repeat(80);
    const folded = icsFold(line);
    for (const part of folded.split("\r\n")) expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, "")).toBe(line);
  });
});

describe("Google Calendar link", () => {
  it("prefills title, UTC dates and location", () => {
    const u = new URL(googleCalendarUrl({ ...ev, location: "https://meet.example.com/x", description: "Be early" }));
    expect(u.origin + u.pathname).toBe("https://calendar.google.com/calendar/render");
    expect(u.searchParams.get("action")).toBe("TEMPLATE");
    expect(u.searchParams.get("text")).toBe(ev.title);
    expect(u.searchParams.get("dates")).toBe("20261201T093000Z/20261201T100000Z");
    expect(u.searchParams.get("location")).toBe("https://meet.example.com/x");
  });
});

describe("month grid", () => {
  it("is six Monday-first weeks that include the whole month", () => {
    const g = monthGrid(2026, 11); // December 2026 starts on a Tuesday
    expect(g).toHaveLength(6);
    expect(g.every((r) => r.length === 7)).toBe(true);
    expect(g[0][0].date.getDay()).toBe(1);
    expect(g[0][0].key).toBe("2026-11-30");
    expect(g[0][0].inMonth).toBe(false);
    expect(g[0][1].key).toBe("2026-12-01");
    expect(g.flat().filter((d) => d.inMonth)).toHaveLength(31);
  });
  it("handles a month that starts on Monday", () => {
    expect(monthGrid(2026, 5)[0][0].key).toBe("2026-06-01");
  });
  it("keys days in local time", () => {
    expect(dayKey(new Date(2026, 11, 5, 23, 59))).toBe("2026-12-05");
  });
});

describe("join window", () => {
  const start = "2026-12-01T09:30:00Z";
  const end = "2026-12-01T10:00:00Z";
  it("is early, open and ended", () => {
    expect(joinWindow(start, end, new Date("2026-12-01T09:00:00Z")).state).toBe("early");
    expect(joinWindow(start, end, new Date("2026-12-01T09:15:00Z")).state).toBe("open");
    expect(joinWindow(start, end, new Date("2026-12-01T09:45:00Z")).state).toBe("open");
    expect(joinWindow(start, end, new Date("2026-12-01T10:00:00Z")).state).toBe("ended");
    expect(joinWindow(start, end).opensAt.toISOString()).toBe("2026-12-01T09:15:00.000Z");
  });
});

describe("placement status", () => {
  it("only an accepted offer (or joined) is placed", () => {
    expect(applicationPlacement({ stage: "offered", offer: { status: "accepted" } })).toBe("placed");
    expect(applicationPlacement({ stage: "joined" })).toBe("placed");
    expect(applicationPlacement({ stage: "offered", offer: { status: "offered" } })).toBe("offered");
    expect(applicationPlacement({ stage: "offered", offer: { status: "declined" } })).toBe("declined");
    expect(applicationPlacement({ stage: "shortlisted" })).toBe("in_process");
    expect(applicationPlacement({ stage: "rejected" })).toBe("not_selected");
  });
  it("a student takes their best outcome", () => {
    expect(studentPlacement([])).toBe("not_applied");
    expect(studentPlacement([{ stage: "rejected" }, { stage: "applied" }])).toBe("in_process");
    expect(studentPlacement([{ stage: "rejected" }, { stage: "offered", offer: { status: "accepted" } }, { stage: "shortlisted" }])).toBe("placed");
  });
});

describe("schemas", () => {
  it("accepts only https meeting links", () => {
    expect(meetingUrlSchema.safeParse("https://meet.google.com/abc-defg-hij").success).toBe(true);
    expect(meetingUrlSchema.safeParse("").success).toBe(true);
    expect(meetingUrlSchema.safeParse("http://meet.example.com").success).toBe(false);
    expect(meetingUrlSchema.safeParse("javascript:alert(1)").success).toBe(false);
    expect(meetingUrlSchema.safeParse("data:text/html,x").success).toBe(false);
  });
  it("validates an offer", () => {
    expect(offerBodySchema.parse({ ctcLpa: "12.5" })).toEqual({ ctcLpa: 12.5, status: "offered" });
    expect(offerBodySchema.safeParse({ ctcLpa: -1 }).success).toBe(false);
    expect(offerBodySchema.safeParse({ ctcLpa: 5, status: "paid" }).success).toBe(false);
  });
});
