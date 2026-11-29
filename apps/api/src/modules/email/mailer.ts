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

export const emailConfigured = (): boolean => injected || Boolean(config.smtp.host && config.smtp.from);

export function assertEmailConfigured(): void {
  if (!emailConfigured()) throw new AppError(503, "email_not_configured", "Email is not configured on this server. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and SMTP_FROM.");
}

export const mailFrom = (): string => config.smtp.from;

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
  transport ??= nodemailer.createTransport(transportOptions());
  return transport;
}
