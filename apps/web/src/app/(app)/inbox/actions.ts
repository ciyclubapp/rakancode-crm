"use server";
// Sending WhatsApp messages. The message is recorded as "sending" first (so it shows at once and is never
// lost), then Meta is called outside any database transaction, then it's marked sent or failed.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { withBrand, prepareSend, markSent, markFailed, startConversation, ChannelError, MetaError } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireWritableContext, ReadOnlyBrand } from "@/lib/context";
import { whatsappApiFor } from "@/lib/whatsapp";
import { gatewayApi } from "@/lib/gateway";
import { GatewayError } from "@rakancode/core";

export interface SendResult { ok: boolean; message?: string }

async function send(conversationId: string, out: Parameters<typeof prepareSend>[4]): Promise<SendResult> {
  let c;
  try { c = await requireWritableContext(); } catch (e) { if (e instanceof ReadOnlyBrand) return { ok: false, message: e.message }; throw e; }
  const db = database();
  let p;
  try {
    p = await withBrand(db, { brandId: c.brand.id, userId: c.user.id }, (tx) => prepareSend(tx, c.access, c.allCountries, conversationId, out));
  } catch (e) {
    if (e instanceof ChannelError) return { ok: false, message: e.message };
    throw e;
  }
  try {
    let waId: string;
    if (p.kind === "whatsapp_linked") {
      // A number linked by QR: through the gateway, which paces messages like a person.
      const gw = gatewayApi();
      if (!gw) throw new GatewayError("The WhatsApp gateway isn't set up on this server yet.");
      if (out.kind !== "text" || !p.to) throw new GatewayError("Only text messages to a known number can be sent here.");
      waId = await gw.send(p.channelAccountId, p.to, out.body.trim());
    } else {
      const api = await whatsappApiFor(c.brand.id, p.wabaId);
      if (!api || !p.phoneNumberId) throw new MetaError("WhatsApp isn't set up on this server yet.");
      waId = out.kind === "text"
        ? await api.sendText(p.phoneNumberId, { phone: p.to, userId: p.recipient }, out.body.trim())
        : await api.sendTemplate(p.phoneNumberId, { phone: p.to, userId: p.recipient }, out.name, out.language, out.params);
    }
    await withBrand(db, { brandId: c.brand.id }, (tx) => markSent(tx, c.brand.id, p.messageId, waId));
  } catch (e) {
    const known = e instanceof MetaError || e instanceof GatewayError;
    const msg = known ? e.message : "Couldn't reach WhatsApp. Try again.";
    if (!known) console.error("whatsapp send failed", e instanceof Error ? e.message : String(e));
    await withBrand(db, { brandId: c.brand.id }, (tx) => markFailed(tx, c.brand.id, p.messageId, msg));
    revalidatePath(`/inbox/${conversationId}`);
    return { ok: false, message: msg };
  }
  revalidatePath(`/inbox/${conversationId}`);
  return { ok: true };
}

export async function sendTextAction(conversationId: string, body: string, mikaDraft?: "as_is" | "edited" | null): Promise<SendResult> {
  return send(conversationId, { kind: "text", body, mikaDraft: mikaDraft === "as_is" || mikaDraft === "edited" ? mikaDraft : null });
}

export async function sendTemplateAction(conversationId: string, t: { name: string; language: string; params: string[]; preview: string }): Promise<SendResult> {
  if (!/^[a-z0-9_]{1,512}$/.test(t.name) || !/^[A-Za-z_]{2,10}$/.test(t.language)) return { ok: false, message: "Choose a template." };
  const params = t.params.map((x) => String(x).trim());
  if (params.some((x) => !x)) return { ok: false, message: "Fill in every field of the template." };
  return send(conversationId, { kind: "template", name: t.name, language: t.language, params, preview: t.preview.slice(0, 1024) });
}

/** From a lead page: open (or start) the WhatsApp conversation with that lead. */
export async function openLeadChatAction(leadId: string, channelAccountId: string): Promise<void> {
  const c = await requireWritableContext();
  const id = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => startConversation(tx, c.access, c.allCountries, leadId, channelAccountId));
  redirect(`/inbox/${id}`);
}
