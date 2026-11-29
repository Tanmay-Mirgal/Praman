/** Rules for the persistent email queue. Pure: the API worker applies them; nothing here touches a database or SMTP. */

export type EmailJobStatus = "queued" | "processing" | "sent" | "failed";

export const EMAIL_QUEUE = { maxAttempts: 4, backoffBaseMs: 30_000, backoffFactor: 4, staleLockMs: 300_000, concurrency: 3, maxRecipients: 200 } as const;

/** The idempotency key: one email per student, drive and template, whatever the officer clicks. */
export const emailJobKey = (p: { tenantId: string; driveId: string; studentId: string; templateType: string }): string => `${p.tenantId}:${p.driveId}:${p.studentId}:${p.templateType}`;

/** Wait before retrying after attempt number `attempt` (1-based) failed: 30 s, 2 min, 8 min. */
export const backoffMs = (attempt: number): number => EMAIL_QUEUE.backoffBaseMs * EMAIL_QUEUE.backoffFactor ** (attempt - 1);

export interface SmtpFailure {
  transient: boolean;
  reason: string;
  code: string;
}

const NETWORK = new Set(["ECONNECTION", "ETIMEDOUT", "ESOCKET", "ECONNRESET", "ECONNREFUSED", "EDNS", "EPIPE", "EHOSTUNREACH"]);

/** Nodemailer errors carry `code` (EAUTH, ETIMEDOUT, ...) and, for server replies, `responseCode` and `response`. */
export function classifySmtpError(e: unknown): SmtpFailure {
  const err = (typeof e === "object" && e !== null ? e : { message: String(e) }) as { code?: string; responseCode?: number; response?: string; message?: string };
  const text = (err.response || err.message || "SMTP error").toString().slice(0, 300);
  if (err.code === "EAUTH") return { transient: false, reason: "SMTP authentication failed", code: "EAUTH" };
  const rc = err.responseCode;
  if (typeof rc === "number" && rc >= 500 && rc < 600) return { transient: false, reason: text, code: String(rc) };
  if (typeof rc === "number" && rc >= 400 && rc < 500) return { transient: true, reason: text, code: String(rc) };
  if (err.code && NETWORK.has(err.code)) return { transient: true, reason: text, code: err.code };
  if (err.code === "EENVELOPE") return { transient: false, reason: text, code: err.code };
  return { transient: true, reason: text, code: err.code ?? "UNKNOWN" };
}

/** What happens to a job after one send attempt. `job.attempts` already counts the attempt that just ran. */
export function afterAttempt(job: { attempts: number }, outcome: "ok" | SmtpFailure, now: Date): { status: "sent" | "queued" | "failed"; availableAt?: Date; error?: string } {
  if (outcome === "ok") return { status: "sent" };
  if (!outcome.transient || job.attempts >= EMAIL_QUEUE.maxAttempts) return { status: "failed", error: outcome.reason };
  return { status: "queued", availableAt: new Date(now.getTime() + backoffMs(job.attempts)), error: outcome.reason };
}

/** A `processing` job whose worker died: after this long its lock may be taken over. */
export const isStale = (lockedAt: Date | null | undefined, now: Date): boolean => Boolean(lockedAt) && now.getTime() - lockedAt!.getTime() >= EMAIL_QUEUE.staleLockMs;

export function batchProgress(statuses: EmailJobStatus[]): { total: number; queued: number; processing: number; sent: number; failed: number; done: boolean } {
  const n = (s: EmailJobStatus) => statuses.filter((x) => x === s).length;
  const queued = n("queued");
  const processing = n("processing");
  return { total: statuses.length, queued, processing, sent: n("sent"), failed: n("failed"), done: queued === 0 && processing === 0 };
}
