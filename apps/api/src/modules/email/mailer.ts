import nodemailer, { type Transporter } from "nodemailer";
import { config } from "../../config";
import { AppError } from "../../util/errors";

let transport: Transporter | null = null;
let injected = false;

/** Tests inject a fake transport; pass null to restore the real one. */
export function setMailTransport(t: Transporter | null): void {
  transport = t;
  injected = t !== null;
}

/**
 * "smtp" = real server configured; "log" = development only, prints messages instead of sending (EMAIL_TRANSPORT=log);
 * "none" = not configured. The log transport is never honoured in production, so mail cannot silently go nowhere there.
 */
export function resolveEmailMode(env: { host?: string; from?: string; transport?: string; nodeEnv?: string }): "smtp" | "log" | "none" {
  if (env.host && env.from) return "smtp";
  if (env.transport === "log" && env.nodeEnv !== "production") return "log";
  return "none";
}
const mode = () => resolveEmailMode({ host: config.smtp.host, from: config.smtp.from, transport: process.env.EMAIL_TRANSPORT, nodeEnv: process.env.NODE_ENV });

export const emailConfigured = (): boolean => injected || mode() !== "none";

export function assertEmailConfigured(): void {
  if (!emailConfigured()) throw new AppError(503, "email_not_configured", "Email is not configured on this server. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and SMTP_FROM.");
}

export const mailFrom = (): string => config.smtp.from || (mode() === "log" ? "Praman Dev <dev@localhost>" : "");

/** Pooled and rate-limited so a provider does not throttle a batch. Credentials come only from the environment. */
export const transportOptions = () => ({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
    pool: true as const,
    maxConnections: 3,
    maxMessages: 100,
    rateDelta: 1000,
    rateLimit: config.smtp.ratePerSec,
    connectionTimeout: 30_000,
    socketTimeout: 30_000,
});

export function getTransport(): Transporter {
  assertEmailConfigured();
  if (!transport && mode() === "log") {
    // Development only: show what would be sent. The recipient is masked; the body is shown so templates can be checked.
    const t = nodemailer.createTransport({ jsonTransport: true });
    const send = t.sendMail.bind(t);
    t.sendMail = (async (msg: Parameters<typeof send>[0]) => {
      const to = String(msg.to ?? "");
      console.log(`[mail:dev] to ${to.replace(/^(.).*(@.*)$/, "$1***$2")} | ${msg.subject}\n${msg.text ?? ""}`);
      return send(msg);
    }) as typeof t.sendMail;
    transport = t;
  }
  transport ??= nodemailer.createTransport(transportOptions());
  return transport;
}
