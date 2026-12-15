// Alerts for hand-offs (decision 0010): always in the CRM (the Hand-offs queue and its menu count), and,
// per brand setting, by email and by WhatsApp from the brand's own number linked by QR to the staff
// member's mobile. A failure on one channel never stops the others.
import { withBrand, getHandoffSettings, type HandoffAlert } from "@rakancode/core";
import { database } from "./db";
import { sendMail } from "./mail";
import { handoffEmail } from "./emails";
import { brandMail } from "./brandMail";
import { gatewayApi } from "./gateway";

/** A connected number linked by QR to send staff alerts from: the lead's own chat number first. */
async function alertNumber(brandId: string, conversationId: string | null): Promise<string | null> {
  return (await withBrand(database(), { brandId }, (tx) => tx.query<{ id: string }>(
    `SELECT a.id FROM channel_accounts a
      WHERE a.brand_id = $1 AND a.kind = 'whatsapp_linked' AND a.status = 'active' AND a.link_state = 'connected'
      ORDER BY a.id = (SELECT channel_account_id FROM conversations WHERE id = $2::uuid) DESC NULLS LAST, a.created_at LIMIT 1`,
    [brandId, conversationId])))[0]?.id ?? null;
}

export async function sendHandoffAlerts(alerts: (HandoffAlert | null | undefined)[]): Promise<void> {
  for (const a of alerts) {
    if (!a || !a.recipients.length) continue;
    try {
      const settings = await withBrand(database(), { brandId: a.brandId }, (tx) => getHandoffSettings(tx, a.brandId));
      const { brand, origin } = await brandMail(a.brandId);
      const url = `${origin}/handoffs?h=${a.handoffId}`;
      if (settings.email) {
        for (const r of a.recipients) {
          if (!r.email) continue;
          const e = handoffEmail(brand, { kind: a.kind, leadName: a.leadName, reason: a.reason, unitName: a.unitName, minutes: a.minutes, name: r.name.split(" ")[0] || r.name }, url);
          await sendMail({ to: r.email, toName: r.name, subject: e.subject, html: e.html, text: e.text, category: "handoff", fromName: brand.fromName, brandId: brand.brandId })
            .catch((err) => console.error("handoff email not sent", err instanceof Error ? err.message : String(err)));
        }
      }
      if (settings.whatsapp) {
        const gw = gatewayApi();
        const from = gw ? await alertNumber(a.brandId, a.conversationId) : null;
        if (gw && from) {
          const text = a.kind === "given" ? `🔔 ${a.leadName} is now yours (${a.reason}). Please reply to the lead.\n${url}`
            : a.kind === "mika" ? `🔔 Mika handed ${a.leadName} to you${a.reason ? `: ${a.reason}` : ""}.\n${url}`
            : a.kind === "branch" ? `🔔 New lead for ${a.unitName}: ${a.leadName}. Take it within ${a.minutes} min or it moves on.\n${url}`
            : `🔔 ${a.leadName} is back with HQ: ${a.reason}.\n${url}`;
          for (const r of a.recipients) {
            if (!r.mobile) continue;
            await gw.send(from, r.mobile, text).catch((err) => console.error("handoff WhatsApp not sent", err instanceof Error ? err.message : String(err)));
          }
        }
      }
    } catch (err) {
      console.error("handoff alert failed", a.handoffId, err instanceof Error ? err.message : String(err));
    }
  }
}
