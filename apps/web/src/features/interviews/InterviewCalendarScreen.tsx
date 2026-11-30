"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, Clock, Download, User, Video } from "lucide-react";
import { dayKey, googleCalendarUrl, joinWindow, monthGrid } from "@praman/shared/src/calendar";
import { api, downloadFile, type UpcomingInterview } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { Loading } from "@/components/shared/Loader";
import { PageHeader } from "@/components/shared/PageHeader";
import { useToast } from "@/components/providers";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const time = (d: Date | string) => new Date(d).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const longDay = (d: Date | string) => new Date(d).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
/** The link is rendered as an href, so only https is ever used (the API enforces it too). */
const safeLink = (u: string | undefined) => (u && /^https:\/\//i.test(u) ? u : "");

/** Re-renders every half minute so the Join button opens on time without a refresh. */
function useNow(ms = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

function whenLabel(start: string, now: Date): string {
  const days = Math.round((new Date(dayKey(start) + "T00:00:00").getTime() - new Date(dayKey(now) + "T00:00:00").getTime()) / 86_400_000);
  return days === 0 ? "Today" : days === 1 ? "Tomorrow" : days > 1 ? `In ${days} days` : "Past";
}

export function JoinButton({ interview, now, className }: { interview: UpcomingInterview; now: Date; className?: string }) {
  const link = safeLink(interview.meetingUrl);
  const w = joinWindow(interview.start, interview.end, now);
  if (w.state === "ended") return <Button disabled variant="outline" className={className}>Interview ended</Button>;
  if (!link) return <p className="text-sm text-muted-foreground">The joining link will be shared with you before the interview.</p>;
  if (w.state === "early") {
    return (
      <Button disabled variant="outline" className={className}>
        <Video /> Join opens at {time(w.opensAt)}
      </Button>
    );
  }
  return (
    <Button asChild className={className}>
      <a href={link} target="_blank" rel="noopener noreferrer">
        <Video /> Join interview
      </a>
    </Button>
  );
}

function EventDialog({ interview, now, onClose }: { interview: UpcomingInterview | null; now: Date; onClose: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <Dialog open={interview !== null} onOpenChange={(o) => !o && onClose()}>
      {interview && (
        <DialogContent title={`${interview.company} interview`} description={interview.roleTitle}>
          <dl className="space-y-3 text-sm">
            <div className="flex gap-3">
              <CalendarDays className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <div>
                <dt className="sr-only">When</dt>
                <dd>
                  <b>{longDay(interview.start)}</b>
                  <br />
                  {time(interview.start)} to {time(interview.end)} <span className="text-muted-foreground">({tz})</span>
                </dd>
              </div>
            </div>
            {interview.interviewer && (
              <div className="flex gap-3">
                <User className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div>
                  <dt className="sr-only">Interviewer</dt>
                  <dd>{interview.interviewer}</dd>
                </div>
              </div>
            )}
            {safeLink(interview.meetingUrl) && (
              <div className="flex gap-3">
                <Video className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <dt className="sr-only">Meeting link</dt>
                  <dd className="break-all text-muted-foreground">{safeLink(interview.meetingUrl)}</dd>
                </div>
              </div>
            )}
          </dl>
          <div className="mt-5">
            <JoinButton interview={interview} now={now} className="w-full" />
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <Button asChild variant="outline">
              <a
                href={googleCalendarUrl({
                  title: `Interview: ${interview.company} (${interview.roleTitle})`,
                  start: interview.start,
                  end: interview.end,
                  description: [`Interview for ${interview.roleTitle} at ${interview.company}.`, interview.interviewer ? `Interviewer: ${interview.interviewer}.` : "", safeLink(interview.meetingUrl) ? `Join: ${safeLink(interview.meetingUrl)}` : ""].filter(Boolean).join("\n"),
                  location: safeLink(interview.meetingUrl) || undefined,
                })}
                target="_blank"
                rel="noopener noreferrer"
              >
                <CalendarPlus /> Add to Google Calendar
              </a>
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await downloadFile(`/me/interviews/${interview.id}/ics`, "praman-interview.ics");
                } catch (e) {
                  toast(e instanceof Error ? e.message : "Could not download the calendar file");
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Download /> Download .ics
            </Button>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">The .ics file works with Google, Apple and Outlook calendars and sets reminders one day and 15 minutes before.</p>
        </DialogContent>
      )}
    </Dialog>
  );
}

function AgendaItem({ i, now, onOpen }: { i: UpcomingInterview; now: Date; onOpen: () => void }) {
  const d = new Date(i.start);
  return (
    <li className="rounded-xl border bg-card p-3">
      <button type="button" onClick={onOpen} className="flex w-full items-start gap-3 text-left">
        <span className="flex size-12 shrink-0 flex-col items-center justify-center rounded-lg bg-primary-soft text-primary">
          <span className="metric text-lg font-semibold leading-none">{d.getDate()}</span>
          <span className="text-[11px] uppercase">{d.toLocaleDateString(undefined, { month: "short" })}</span>
        </span>
        <span className="min-w-0 flex-1">
          <b className="block truncate">{i.company}</b>
          <span className="block truncate text-xs text-muted-foreground">{i.roleTitle}</span>
          <span className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Clock className="size-3.5" /> {time(i.start)} to {time(i.end)}
          </span>
        </span>
        <Badge variant={whenLabel(i.start, now) === "Today" ? "attention" : whenLabel(i.start, now) === "Past" ? "neutral" : "progress"}>{whenLabel(i.start, now)}</Badge>
      </button>
      <div className="mt-3">
        <JoinButton interview={i} now={now} className="w-full" />
      </div>
    </li>
  );
}

export function InterviewCalendarScreen() {
  const toast = useToast();
  const now = useNow();
  const q = useQuery({ queryKey: ["interviews"], queryFn: () => api<{ interviews: UpcomingInterview[] }>("/me/interviews") });
  const [cursor, setCursor] = useState(() => {
    const n = new Date();
    return { y: n.getFullYear(), m: n.getMonth() };
  });
  const [openId, setOpenId] = useState<string | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  const interviews = useMemo(() => q.data?.interviews ?? [], [q.data]);
  const byDay = useMemo(() => {
    const m = new Map<string, UpcomingInterview[]>();
    for (const i of interviews) m.set(dayKey(i.start), [...(m.get(dayKey(i.start)) ?? []), i]);
    return m;
  }, [interviews]);
  const grid = useMemo(() => monthGrid(cursor.y, cursor.m), [cursor]);
  const todayKey = dayKey(now);
  const upcoming = interviews.filter((i) => new Date(i.end) > now);
  const shown = selectedDay ? (byDay.get(selectedDay) ?? []) : upcoming.slice(0, 8);
  const open = interviews.find((i) => i.id === openId) ?? null;

  const step = (delta: number) => setCursor((c) => {
    const d = new Date(c.y, c.m + delta, 1);
    return { y: d.getFullYear(), m: d.getMonth() };
  });

  if (q.isLoading) return <Loading />;
  if (q.isError) return <p role="alert" className="text-sm text-destructive">Could not load your interviews.</p>;

  return (
    <div className="space-y-6">
      <PageHeader title="Interview calendar" hint="Your scheduled interviews. Join from here when it is time, and add them to your own calendar to get reminders.">
        {upcoming.length > 0 && (
          <Button
            variant="outline"
            onClick={() => downloadFile("/me/interviews.ics", "praman-interviews.ics").catch((e) => toast(e instanceof Error ? e.message : "Could not download the calendar file"))}
          >
            <Download /> Download all (.ics)
          </Button>
        )}
      </PageHeader>

      {interviews.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="No interviews scheduled yet"
          description="When your placement officer schedules an interview it appears here, with a Join button and an invite you can add to Google Calendar."
          action={{ label: "See placement drives", href: "/student/drives" }}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <Card>
            <CardContent className="p-3 sm:p-5">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">{new Date(cursor.y, cursor.m, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" })}</h2>
                <div className="flex items-center gap-1">
                  <Button variant="outline" size="sm" onClick={() => { const n = new Date(); setCursor({ y: n.getFullYear(), m: n.getMonth() }); setSelectedDay(null); }}>
                    Today
                  </Button>
                  <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => step(-1)}>
                    <ChevronLeft />
                  </Button>
                  <Button variant="outline" size="icon" aria-label="Next month" onClick={() => step(1)}>
                    <ChevronRight />
                  </Button>
                </div>
              </div>
              <div role="grid" aria-label="Interview calendar" className="overflow-hidden rounded-lg border">
                <div role="row" className="grid grid-cols-7 border-b bg-muted/60 text-center text-xs font-medium text-muted-foreground">
                  {WEEKDAYS.map((w) => (
                    <div key={w} role="columnheader" className="py-2">{w}</div>
                  ))}
                </div>
                {grid.map((row, ri) => (
                  <div key={ri} role="row" className="grid grid-cols-7">
                    {row.map((day) => {
                      const items = byDay.get(day.key) ?? [];
                      const isToday = day.key === todayKey;
                      const selected = day.key === selectedDay;
                      return (
                        <div
                          key={day.key}
                          role="gridcell"
                          onClick={() => setSelectedDay(selected ? null : day.key)}
                          className={`min-h-14 cursor-pointer border-b border-r p-1 text-left align-top last:border-r-0 sm:min-h-24 sm:p-1.5 ${day.inMonth ? "bg-card" : "bg-muted/40 text-muted-foreground"} ${selected ? "ring-2 ring-inset ring-primary" : ""}`}
                        >
                          <span className={`metric inline-flex size-6 items-center justify-center rounded-full text-xs ${isToday ? "bg-primary font-semibold text-primary-foreground" : ""}`} aria-label={longDay(day.date)}>
                            {day.date.getDate()}
                          </span>
                          <div className="mt-1 hidden space-y-1 sm:block">
                            {items.slice(0, 2).map((i) => (
                              <button
                                key={i.id}
                                type="button"
                                onClick={(e) => { e.stopPropagation(); setOpenId(i.id); }}
                                className="block w-full truncate rounded bg-progress-soft px-1.5 py-0.5 text-left text-[11px] font-medium text-progress-fg hover:bg-progress-soft/70"
                                title={`${time(i.start)} ${i.company}`}
                              >
                                {time(i.start)} {i.company}
                              </button>
                            ))}
                            {items.length > 2 && <span className="block px-1 text-[11px] text-muted-foreground">+{items.length - 2} more</span>}
                          </div>
                          {items.length > 0 && (
                            <div className="mt-1 flex gap-0.5 sm:hidden" aria-hidden="true">
                              {items.slice(0, 3).map((i) => (
                                <span key={i.id} className="size-1.5 rounded-full bg-progress" />
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs text-muted-foreground">Times are shown in your time zone ({Intl.DateTimeFormat().resolvedOptions().timeZone}). Tap a day to filter the list.</p>
            </CardContent>
          </Card>

          <aside aria-label="Agenda" className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">{selectedDay ? `On ${longDay(selectedDay + "T00:00:00")}` : "Upcoming"}</h2>
              {selectedDay && (
                <Button variant="link" size="sm" onClick={() => setSelectedDay(null)}>
                  Show upcoming
                </Button>
              )}
            </div>
            {shown.length === 0 ? (
              <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">{selectedDay ? "No interviews on this day." : "No upcoming interviews. Past ones are still on the calendar."}</p>
            ) : (
              <ul className="space-y-3">
                {shown.map((i) => (
                  <AgendaItem key={i.id} i={i} now={now} onOpen={() => setOpenId(i.id)} />
                ))}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">
              Not seeing an interview? It appears once your placement officer schedules it. <Link href="/student/drives" className="text-primary underline-offset-4 hover:underline">Check your drives</Link>.
            </p>
          </aside>
        </div>
      )}
      <EventDialog interview={open} now={now} onClose={() => setOpenId(null)} />
    </div>
  );
}
