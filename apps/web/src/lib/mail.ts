// Sending email through SendGrid's web API (works from Cloudflare Workers; no SMTP).
// The key is the Worker secret SENDGRID_API_KEY, with "Mail Send" permission only. Locally, with no key,
// emails are written to the server log instead, so sign-in flows can be tried without sending anything.
import { appEnv } from "./env";

export interface Mail { to: string; toName?: string | null; subject: string; html: string; text: string; category: string }

export class MailError extends Error {}

export async function sendMail(m: Mail): Promise<void> {
  const env = appEnv();
  const from = env.MAIL_FROM ?? "no-reply@rakancode.com";
  const fromName = env.MAIL_FROM_NAME ?? "Rakancode";
  if (!env.SENDGRID_API_KEY) {
    if (env.ENVIRONMENT === "local") {
      console.log(`[mail:local] to=${m.to} subject=${JSON.stringify(m.subject)}\n${m.text}`);
      return;
    }
    throw new MailError("Email is not set up (SENDGRID_API_KEY missing).");
  }
  const res = await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: { authorization: `Bearer ${env.SENDGRID_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: m.to, ...(m.toName ? { name: m.toName } : {}) }] }],
      from: { email: from, name: fromName },
      subject: m.subject,
      content: [{ type: "text/plain", value: m.text }, { type: "text/html", value: m.html }],
      categories: [m.category, env.ENVIRONMENT ?? "unknown"],
      // Account emails: no click or open tracking, so links stay exactly as written.
      tracking_settings: { click_tracking: { enable: false, enable_text: false }, open_tracking: { enable: false } },
    }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    throw new MailError(`SendGrid refused the email (${res.status}): ${detail}`);
  }
}
