import type { Transporter } from "nodemailer";

export interface SentMail {
  to: string;
  subject: string;
  text: string;
  html: string;
  messageId?: string;
  replyTo?: string;
  icalEvent?: { method?: string; content?: string };
}

/**
 * A fake SMTP transport. It records what was sent, can fail scripted recipients (each queued error is used once, then
 * sending works), can be slowed down, and tracks how many sends were in flight at once.
 */
export function fakeTransport(opts: { delayMs?: number } = {}) {
  const sent: SentMail[] = [];
  const failures = new Map<string, Array<Record<string, unknown>>>();
  const attempts = new Map<string, number>();
  let inFlight = 0;
  const state = { peak: 0, calls: 0 };
  const transport = {
    async sendMail(msg: Record<string, unknown>) {
      const to = String(msg.to);
      state.calls++;
      attempts.set(to, (attempts.get(to) ?? 0) + 1);
      inFlight++;
      state.peak = Math.max(state.peak, inFlight);
      try {
        if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
        const next = failures.get(to)?.shift();
        if (next) throw Object.assign(new Error(String(next.response ?? next.message ?? "smtp error")), next);
        sent.push({ to, subject: String(msg.subject), text: String(msg.text), html: String(msg.html), messageId: msg.messageId as string | undefined, replyTo: msg.replyTo as string | undefined, icalEvent: msg.icalEvent as SentMail["icalEvent"] });
        return { messageId: String(msg.messageId ?? "fake") };
      } finally {
        inFlight--;
      }
    },
  } as unknown as Transporter;
  return {
    transport,
    sent,
    state,
    attempts: (to: string) => attempts.get(to) ?? 0,
    /** The next `errors.length` sends to this address fail with these errors, in order. */
    failNext: (to: string, ...errors: Array<Record<string, unknown>>) => failures.set(to, [...(failures.get(to) ?? []), ...errors]),
  };
}
