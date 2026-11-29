/**
 * Checks the SMTP settings in .env. By default it only connects and authenticates (sends nothing).
 *   npm run smtp:check -w @praman/api            connect + authenticate
 *   npm run smtp:check -w @praman/api -- --send  also sends one test message to SMTP_USER
 */
import nodemailer from "nodemailer";
import { config } from "../config";
import { mailFrom, transportOptions } from "../modules/email/mailer";

if (!config.smtp.host || !config.smtp.from) {
  console.error("SMTP is not configured. Set SMTP_HOST and SMTP_FROM (and SMTP_PORT, SMTP_USER, SMTP_PASS) in the repo-root .env.");
  process.exit(2);
}
const t = nodemailer.createTransport(transportOptions());
try {
  await t.verify();
  console.log(`Connected to ${config.smtp.host}:${config.smtp.port} and authenticated.`);
  if (process.argv.includes("--send")) {
    if (!config.smtp.user) throw new Error("SMTP_USER is empty, so there is no address to send the test message to.");
    const info = await t.sendMail({ from: mailFrom(), to: config.smtp.user, subject: "Praman SMTP check", text: "If you can read this, Praman can send email." });
    console.log(`Sent a test message to ${config.smtp.user.replace(/^(.).*(@.*)$/, "$1***$2")} (id ${info.messageId}).`);
  }
  t.close();
} catch (e) {
  console.error(`SMTP check failed: ${e instanceof Error ? e.message : String(e)}`);
  t.close();
  process.exit(1);
}
