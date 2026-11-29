import { describe, expect, it } from "vitest";
import { afterAttempt, backoffMs, batchProgress, classifySmtpError, EMAIL_QUEUE, emailJobKey, isStale } from "./emailQueue";

const now = new Date("2026-06-01T10:00:00Z");
const transient = { transient: true, reason: "try later", code: "421" };
const permanent = { transient: false, reason: "550 no such user", code: "550" };

describe("email queue rules", () => {
  it("states the agreed limits", () => {
    expect(EMAIL_QUEUE).toEqual({ maxAttempts: 4, backoffBaseMs: 30_000, backoffFactor: 4, staleLockMs: 300_000, concurrency: 3, maxRecipients: 200 });
  });

  it("the idempotency key is stable and differs per tenant, drive, student and template", () => {
    const base = { tenantId: "t1", driveId: "d1", studentId: "s1", templateType: "shortlist_notification" };
    expect(emailJobKey(base)).toBe(emailJobKey({ ...base }));
    for (const k of Object.keys(base) as Array<keyof typeof base>) expect(emailJobKey({ ...base, [k]: "other" })).not.toBe(emailJobKey(base));
  });

  it("backs off 30 seconds, 2 minutes, 8 minutes", () => {
    expect([1, 2, 3].map(backoffMs)).toEqual([30_000, 120_000, 480_000]);
  });

  it("treats 4xx replies and network errors as transient", () => {
    for (const e of [{ responseCode: 421, response: "421 try again" }, { responseCode: 450 }, { code: "ECONNECTION" }, { code: "ETIMEDOUT" }, { code: "ESOCKET" }, { code: "ECONNRESET" }, { code: "EDNS" }]) {
      expect(classifySmtpError(e).transient, JSON.stringify(e)).toBe(true);
    }
  });

  it("treats 5xx replies as permanent and keeps the server's text as the reason", () => {
    const r = classifySmtpError({ responseCode: 550, response: "550 5.1.1 mailbox unavailable", code: "EENVELOPE" });
    expect(r).toMatchObject({ transient: false, reason: "550 5.1.1 mailbox unavailable" });
    expect(classifySmtpError({ responseCode: 554, message: "rejected" }).transient).toBe(false);
  });

  it("an authentication failure is permanent with a clear reason, so a wrong password fails fast", () => {
    expect(classifySmtpError({ code: "EAUTH", message: "Invalid login: 535 bad credentials" })).toMatchObject({ transient: false, reason: "SMTP authentication failed", code: "EAUTH" });
  });

  it("an unknown error is transient", () => {
    expect(classifySmtpError(new Error("something odd"))).toMatchObject({ transient: true, reason: "something odd" });
    expect(classifySmtpError("string error").transient).toBe(true);
  });

  it("afterAttempt: success is sent", () => {
    expect(afterAttempt({ attempts: 1 }, "ok", now)).toEqual({ status: "sent" });
  });

  it("afterAttempt: a transient failure is requeued with backoff until the last attempt, then failed with the reason", () => {
    expect(afterAttempt({ attempts: 1 }, transient, now)).toEqual({ status: "queued", availableAt: new Date(now.getTime() + 30_000), error: "try later" });
    expect(afterAttempt({ attempts: 3 }, transient, now)).toMatchObject({ status: "queued", availableAt: new Date(now.getTime() + 480_000) });
    expect(afterAttempt({ attempts: 4 }, transient, now)).toEqual({ status: "failed", error: "try later" });
  });

  it("afterAttempt: a permanent failure stops at once", () => {
    expect(afterAttempt({ attempts: 1 }, permanent, now)).toEqual({ status: "failed", error: "550 no such user" });
  });

  it("a lock is stale from five minutes on", () => {
    expect(isStale(new Date(now.getTime() - 299_999), now)).toBe(false);
    expect(isStale(new Date(now.getTime() - 300_000), now)).toBe(true);
    expect(isStale(null, now)).toBe(false);
  });

  it("counts a batch and is done only when nothing is waiting or in flight", () => {
    expect(batchProgress(["sent", "sent", "failed"])).toEqual({ total: 3, queued: 0, processing: 0, sent: 2, failed: 1, done: true });
    expect(batchProgress(["sent", "queued", "processing", "failed"])).toEqual({ total: 4, queued: 1, processing: 1, sent: 1, failed: 1, done: false });
    expect(batchProgress([])).toEqual({ total: 0, queued: 0, processing: 0, sent: 0, failed: 0, done: true });
  });
});
