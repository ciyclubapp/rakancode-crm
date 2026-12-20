// Mika autopilot for new WhatsApp messages (decision 0008, "Autopilot"). Runs after the webhook has
// answered, so Meta and the gateway never wait on the AI. Mika waits a few seconds first, so a lead who
// sends three short messages in a row gets one answer to all of them.
import { after } from "next/server";
import { runAutopilot, GatewayError, MetaError, type NewInbound, type AutopilotSend } from "@rakancode/core";
import { database } from "./db";
import { mikaAi } from "./ai";
import { gatewayApi } from "./gateway";
import { whatsappApiFor } from "./whatsapp";
import { appEnv } from "./env";
import { sendHandoffAlerts } from "./handoffAlerts";

const WAIT_MS = 8000;

export function sender(brandId: string): AutopilotSend {
  return async (p, text) => {
    if (p.kind === "whatsapp_linked") {
      const gw = gatewayApi();
      if (!gw || !p.to) throw new GatewayError("The WhatsApp gateway isn't reachable.");
      return gw.send(p.channelAccountId, p.to, text);
    }
    const api = await whatsappApiFor(brandId, p.wabaId);
    if (!api || !p.phoneNumberId) throw new MetaError("WhatsApp isn't set up on this server.");
    return api.sendText(p.phoneNumberId, { phone: p.to, userId: p.recipient }, text);
  };
}

/** After the response: let Mika consider each new message (she answers only the latest per chat). */
export function autopilotAfter(inbound: NewInbound[]): void {
  if (!inbound.length) return;
  const ai = mikaAi();
  if (!ai) return;
  // The latest new message per conversation.
  const latest = new Map<string, NewInbound>();
  for (const m of inbound) latest.set(m.conversationId, m);
  const wait = appEnv().ENVIRONMENT === "local" && process.env.AUTOPILOT_WAIT_MS ? Number(process.env.AUTOPILOT_WAIT_MS) : WAIT_MS;
  after(async () => {
    await new Promise((r) => setTimeout(r, wait));
    for (const m of latest.values()) {
      try {
        const r = await runAutopilot(database(), ai, sender(m.brandId), m);
        if (r.status === "failed") console.warn("mika autopilot failed", r.reason);
        else if (r.alert) await sendHandoffAlerts([r.alert]);
      } catch (e) {
        console.error("mika autopilot error", e instanceof Error ? e.message : String(e));
      }
    }
  });
}
