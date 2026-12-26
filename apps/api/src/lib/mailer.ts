import nodemailer, { type Transporter } from "nodemailer";
import { env } from "../env.js";

export interface Mail { to: string; subject: string; text: string; html?: string; link?: string }

/** Development-only mailbox so email flows work without a provider. Never enabled in production. */
export const devOutbox: { to: string; subject: string; link: string; createdAt: string }[] = [];

export type MailProvider = "smtp" | "resend" | "dev-outbox" | "none";

export function mailProvider(): MailProvider {
  if (env.smtpUrl) return "smtp";
  if (env.resendApiKey) return "resend";
  return env.isProd ? "none" : "dev-outbox";
}

let smtp: Transporter | null = null;

/**
 * Sends a transactional email. Throws when delivery fails so callers can log it;
 * auth endpoints still answer the same way to avoid revealing which emails exist.
 */
export async function sendMail(mail: Mail): Promise<void> {
  const provider = mailProvider();
  if (provider === "smtp") {
    smtp ??= nodemailer.createTransport(env.smtpUrl!);
    await smtp.sendMail({ from: env.mailFrom, to: mail.to, subject: mail.subject, text: mail.text, html: mail.html });
    return;
  }
  if (provider === "resend") {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${env.resendApiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ from: env.mailFrom, to: [mail.to], subject: mail.subject, text: mail.text, html: mail.html }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Resend returned ${res.status}`);
    return;
  }
  if (provider === "dev-outbox") {
    devOutbox.unshift({ to: mail.to, subject: mail.subject, link: mail.link ?? "", createdAt: new Date().toISOString() });
    devOutbox.splice(30);
    return;
  }
  throw new Error("No email provider configured (set SMTP_URL or RESEND_API_KEY)");
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** A plain, accessible single-button email. */
export function actionEmail(opts: { heading: string; body: string; action: string; link: string; footer: string }) {
  const text = `${opts.heading}\n\n${opts.body}\n\n${opts.action}: ${opts.link}\n\n${opts.footer}`;
  const html = `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#111">
<h1 style="font-size:20px">${esc(opts.heading)}</h1><p style="line-height:1.5">${esc(opts.body)}</p>
<p><a href="${esc(opts.link)}" style="display:inline-block;background:#7c6cf2;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">${esc(opts.action)}</a></p>
<p style="font-size:12px;color:#666;line-height:1.5">${esc(opts.footer)}<br>${esc(opts.link)}</p></div>`;
  return { text, html };
}
