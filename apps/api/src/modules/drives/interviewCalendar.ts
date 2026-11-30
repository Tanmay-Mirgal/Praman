import { googleCalendarUrl, type CalendarEvent } from "@praman/shared";

interface SlotLike {
  _id?: unknown;
  applicationId: unknown;
  start: Date;
  end: Date;
  interviewer?: string | null;
  meetingUrl?: string | null;
  sequence?: number | null;
}
interface DriveLike {
  company: string;
  roleTitle: string;
}

/**
 * The calendar event for one interview slot. The UID is per application, so when an interview is rescheduled the new
 * slot (higher `sequence`) updates the same event in the student's calendar rather than adding a second one.
 */
export function slotEvent(slot: SlotLike, drive: DriveLike, extra: Pick<CalendarEvent, "organizer" | "attendee"> = {}): CalendarEvent {
  const link = slot.meetingUrl || undefined;
  const lines = [`Interview for ${drive.roleTitle} at ${drive.company}.`];
  if (slot.interviewer) lines.push(`Interviewer: ${slot.interviewer}.`);
  if (link) lines.push(`Join: ${link}`);
  return {
    uid: `application-${String(slot.applicationId)}@praman`,
    title: `Interview: ${drive.company} (${drive.roleTitle})`,
    start: slot.start,
    end: slot.end,
    description: lines.join("\n"),
    location: link,
    url: link,
    sequence: slot.sequence ?? 0,
    ...extra,
  };
}

export const googleLinkFor = (slot: SlotLike, drive: DriveLike): string => googleCalendarUrl(slotEvent(slot, drive));
