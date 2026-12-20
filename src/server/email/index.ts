import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import nodemailer, { type Transporter } from "nodemailer";
import { getEnv } from "@/server/env";
import { logger } from "@/server/logger";

/**
 * Outgoing email behind an interface.
 *   dev-outbox  writes each message to .dev-outbox/ (gitignored) so links can be opened locally.
 *   smtp        sends through any SMTP service (Google Workspace, Zoho, Microsoft 365, Brevo,
 *               Amazon SES, …) using SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASSWORD.
 * Message bodies are never logged: they may contain single-use links.
 */
export type EmailMessage = {
  to: string;
  subject: string;
  /** Plain text: always sent (and what dev-outbox shows). */
  text: string;
  /** Optional HTML version (see ./layout). */
  html?: string;
  /** Where replies go, if not the From address. Defaults to EMAIL_REPLY_TO. */
  replyTo?: string;
};

export interface EmailProvider {
  send(message: EmailMessage): Promise<void>;
}

class DevOutboxEmail implements EmailProvider {
  constructor(
    private readonly dir: string,
    private readonly from: string,
    private readonly replyTo: string | undefined
  ) {}

  async send(message: EmailMessage) {
    await mkdir(this.dir, { recursive: true });
    const safeTo = message.to.replace(/[^a-z0-9@._-]/gi, "_");
    const stamp = `${new Date().toISOString().replace(/[:.]/g, "-")}-${safeTo}-${randomUUID().slice(0, 8)}`;
    const file = path.join(this.dir, `${stamp}.eml`);
    const replyTo = message.replyTo ?? this.replyTo;
    const body = [`From: ${this.from}`, `To: ${message.to}`, ...(replyTo ? [`Reply-To: ${replyTo}`] : []), `Subject: ${message.subject}`, `Date: ${new Date().toUTCString()}`, "", message.text, ""].join("\r\n");
    await writeFile(file, body, "utf8");
    // The HTML version alongside, to preview how it looks in a mail app.
    if (message.html) await writeFile(path.join(this.dir, `${stamp}.html`), message.html, "utf8");
    logger.info("email written to dev outbox", { to: message.to, subject: message.subject, file: path.basename(file) });
  }
}

class SmtpEmail implements EmailProvider {
  constructor(
    private readonly transport: Transporter,
    private readonly from: string,
    private readonly replyTo: string | undefined
  ) {}

  async send(message: EmailMessage) {
    const info = await this.transport.sendMail({
      from: this.from,
      to: message.to,
      replyTo: message.replyTo ?? this.replyTo,
      subject: message.subject,
      text: message.text,
      ...(message.html ? { html: message.html } : {}),
    });
    logger.info("email sent", { to: message.to, subject: message.subject, messageId: info.messageId });
  }
}

let provider: EmailProvider | undefined;

export function getEmailProvider(): EmailProvider {
  if (provider) return provider;
  const env = getEnv();
  if (env.EMAIL_PROVIDER === "smtp") {
    const transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      // Port 465: TLS from the start. Other ports (587): STARTTLS, required.
      secure: env.SMTP_PORT === 465,
      requireTLS: env.SMTP_PORT !== 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    });
    return (provider = new SmtpEmail(transport, env.EMAIL_FROM, env.EMAIL_REPLY_TO));
  }
  return (provider = new DevOutboxEmail(path.resolve(".dev-outbox"), env.EMAIL_FROM, env.EMAIL_REPLY_TO));
}

/** For a settings check: can we reach and log in to the SMTP server? (No email is sent.) */
export async function verifySmtp(): Promise<{ ok: true } | { ok: false; error: string }> {
  const env = getEnv();
  if (env.EMAIL_PROVIDER !== "smtp") return { ok: false, error: "EMAIL_PROVIDER isn't smtp." };
  try {
    await nodemailer
      .createTransport({ host: env.SMTP_HOST, port: env.SMTP_PORT, secure: env.SMTP_PORT === 465, requireTLS: env.SMTP_PORT !== 465, auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined })
      .verify();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }
}
