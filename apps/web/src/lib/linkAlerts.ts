// Emails HQ (the brand's owners) and the Master Admins when a number linked by QR needs a person.
import { withBrand, linkAlertRecipients, type LinkAlert } from "@rakancode/core";
import { database } from "./db";
import { appEnv } from "./env";
import { sendMail } from "./mail";
import { linkAlertEmail } from "./emails";
import { RAKANCODE_EMAIL } from "./emailBrand";

export async function sendLinkAlerts(alerts: LinkAlert[]): Promise<void> {
  const db = database();
  const env = appEnv();
  for (const a of alerts) {
    try {
      const brandName = (await withBrand(db, { brandId: a.brandId }, (tx) => tx.query<{ name: string }>("SELECT name FROM brands WHERE id = $1", [a.brandId])))[0]?.name ?? "";
      const e = linkAlertEmail(RAKANCODE_EMAIL, { ...a, brandName }, `${env.APP_URL}/platform/brands/${a.brandId}/link/${a.accountId}`);
      for (const r of await linkAlertRecipients(db, a.brandId)) {
        await sendMail({ to: r.email, toName: r.name, subject: e.subject, html: e.html, text: e.text, category: "whatsapp-link-alert", fromName: RAKANCODE_EMAIL.fromName });
      }
    } catch (err) {
      console.error("link alert not sent", a.accountId, err instanceof Error ? err.message : String(err));
    }
  }
}
