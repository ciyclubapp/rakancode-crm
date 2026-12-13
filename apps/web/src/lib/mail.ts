// Sending email. Main sender: Cloudflare Email Service through the EMAIL binding (sending domain
// mail.rakancode.com; the binding only allows no-reply@mail.rakancode.com). Backup: SendGrid's web API,
// switched on with MAIL_PROVIDER=sendgrid and the secret SENDGRID_API_KEY (Mail Send only).
// Locally, with neither, emails are written to the server log so sign-in flows can be tried.
import { appEnv } from "./env";

/** fromName: the sending brand's name (a partner's emails show their own name). */
export interface Mail { to: string; toName?: string | null; subject: string; html: string; text: string; category: string; fromName?: string }

export class MailError extends Error {}

export async function sendMail(m: Mail): Promise<void> {
  const env = appEnv();
  const from = env.MAIL_FROM ?? "no-reply@mail.rakancode.com";
  const fromName = m.fromName ?? env.MAIL_FROM_NAME ?? "Rakancode";
  const provider = env.MAIL_PROVIDER ?? (env.EMAIL ? "cloudflare" : "sendgrid");
  if (provider === "cloudflare" && env.EMAIL) {
    try {
      await env.EMAIL.send({
        from: { email: from, name: fromName },
        to: m.toName ? { email: m.to, name: m.toName } : m.to,
        subject: m.subject, html: m.html, text: m.text,
        headers: { "X-Mail-Category": m.category },
      });
      return;
    } catch (e) {
      const code = (e as { code?: string }).code ?? "";
      throw new MailError(`Cloudflare Email refused the email${code ? ` (${code})` : ""}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (!env.SENDGRID_API_KEY) {
    if (env.ENVIRONMENT === "local") {
      console.log(`[mail:local] to=${m.to} subject=${JSON.stringify(m.subject)}\n${m.text}`);
      return;
    }
    throw new MailError("Email is not set up (no EMAIL binding and no SENDGRID_API_KEY).");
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
