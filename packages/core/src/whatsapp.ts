// WhatsApp through the official Cloud API: numbers per brand, conversations, messages, the 24-hour
// window, and turning a new contact into a lead. HTTP calls to Meta live in whatsappApi.ts; this file
// only reads and writes the database, so a slow Meta never holds a transaction open.
import type { Tx, Database } from "./db";
import { withPlatform, withBrand, withMaster } from "./db";
import { audit, type Actor } from "./audit";
import { intakeLead, addSource, normalisePhone, isWhatsAppUserId } from "./leads";
import { leadScope } from "./leadQueries";
import { closeHandoffsOnReply } from "./handoffs";
import { can, type AccessContext } from "./access";
import type { WebhookMessage, WebhookStatus, WebhookUserIdChange } from "./whatsappApi";

export const WINDOW_HOURS = 24;

export class ChannelError extends Error {}

export interface NewNumber { displayName: string; phone: string; phoneNumberId: string; wabaId: string; pipelineKey?: string | null }

/** Master Admin connects a WhatsApp number to a brand (later brands do this themselves with Embedded Signup). */
export async function connectNumber(db: Database, masterId: string, brandId: string, n: NewNumber, reason: string): Promise<string> {
  return withPlatform(db, { masterId, brandId, mode: "write", reason, detail: { action: "connect_whatsapp", phone_number_id: n.phoneNumberId } }, async (tx) => {
    const phone = normalisePhone(n.phone, "60");
    if (!phone) throw new ChannelError("Enter the number with its country code, e.g. +60 12-345 6789.");
    if (!/^[0-9]{5,30}$/.test(n.phoneNumberId) || !/^[0-9]{5,30}$/.test(n.wabaId)) throw new ChannelError("Phone number ID and WhatsApp Business Account ID are digits, from Meta.");
    const limits = (await tx.query<{ limits: Record<string, unknown> }>("SELECT p.limits FROM brands b JOIN packages p ON p.id = b.package_id WHERE b.id = $1", [brandId]))[0]!.limits;
    const used = (await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM channel_accounts WHERE brand_id = $1 AND status <> 'disconnected'", [brandId]))[0]!.n;
    let max: number | null = typeof limits.chat_accounts === "number" ? limits.chat_accounts : null;
    if (limits.chat_accounts === "per_branch") max = 1 + (await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM units WHERE brand_id = $1 AND status <> 'closed' AND type <> 'hq'", [brandId]))[0]!.n;
    if (max !== null && used >= max) throw new ChannelError(`This brand's package allows ${max} chat number${max === 1 ? "" : "s"}.`);
    const pipeline = n.pipelineKey
      ? (await tx.query<{ key: string }>("SELECT key FROM pipelines WHERE brand_id = $1 AND key = $2 AND active", [brandId, n.pipelineKey]))[0]
      : (await tx.query<{ key: string }>("SELECT key FROM pipelines WHERE brand_id = $1 AND active ORDER BY position LIMIT 1", [brandId]))[0];
    if (!pipeline) throw new ChannelError("The brand needs a pipeline first.");
    const actor: Actor = { type: "platform", id: masterId };
    const key = `whatsapp-${phone}`;
    const existing = (await tx.query<{ id: string }>("SELECT id FROM lead_sources WHERE brand_id = $1 AND key = $2", [brandId, key]))[0];
    const sourceId = existing?.id ?? await addSource(tx, brandId, { key, name: `WhatsApp ${n.displayName}`, kind: "chat", pipelineKey: pipeline.key }, actor);
    const id = crypto.randomUUID();
    await tx.query(
      `INSERT INTO channel_accounts (id, brand_id, kind, display_name, phone, phone_number_id, waba_id, source_id, connected_by)
       VALUES ($1, $2, 'whatsapp_cloud', $3, $4, $5, $6, $7, $8)`,
      [id, brandId, n.displayName.trim(), phone, n.phoneNumberId, n.wabaId, sourceId, masterId]);
    await audit(tx, brandId, actor, { entity: "channel_account", entityId: id, action: "connect", newValue: { phone, phone_number_id: n.phoneNumberId, pipeline: pipeline.key } });
    return id;
  });
}

export interface InboundMessage {
  /** from: the phone number (digits), empty when Meta hides it; userId: the business-scoped user ID; username if they set one. */
  waMessageId: string; from: string; userId?: string | null; username?: string | null; profileName?: string | null; at: Date;
  type: string; body: string; payload: unknown;
}

/**
 * Records a message from a contact. Repeated webhooks are harmless (Meta's message id is unique). A
 * contact without an open lead becomes one through the number's source (same merge rules as forms).
 */
/** Whether these digits are the mobile of someone working in the brand now. */
export async function isTeamNumber(tx: Tx, brandId: string, phone: string | null): Promise<boolean> {
  if (!phone) return false;
  return (await tx.query(
    "SELECT 1 FROM memberships WHERE brand_id = $1 AND active AND (ends_on IS NULL OR ends_on >= current_date) AND mobile = $2 LIMIT 1",
    [brandId, phone])).length > 0;
}

export async function recordInbound(tx: Tx, brandId: string, channelAccountId: string, m: InboundMessage): Promise<{ conversationId: string; leadId: string | null; duplicate: boolean; messageId: string }> {
  const dup = (await tx.query<{ conversation_id: string; id: string }>("SELECT conversation_id, id FROM messages WHERE wa_message_id = $1", [m.waMessageId]))[0];
  if (dup) return { conversationId: dup.conversation_id, leadId: null, duplicate: true, messageId: dup.id };
  const acct = (await tx.query<{ source_id: string | null }>("SELECT source_id FROM channel_accounts WHERE brand_id = $1 AND id = $2", [brandId, channelAccountId]))[0];
  if (!acct) throw new ChannelError("Unknown number");
  const phone = m.from.replace(/\D/g, "") || null;
  const userId = m.userId && isWhatsAppUserId(m.userId) ? m.userId : null;
  if (!phone && !userId) throw new ChannelError("A WhatsApp message without a sender");
  // The same person by their user ID first (stable even if they hide their number), then by phone.
  let conv = userId ? (await tx.query<{ id: string; lead_id: string | null }>(
    "SELECT id, lead_id FROM conversations WHERE channel_account_id = $1 AND contact_user_id = $2 FOR UPDATE", [channelAccountId, userId]))[0] : undefined;
  if (!conv && phone) conv = (await tx.query<{ id: string; lead_id: string | null }>(
    "SELECT id, lead_id FROM conversations WHERE channel_account_id = $1 AND contact_phone = $2 FOR UPDATE", [channelAccountId, phone]))[0];
  if (!conv) {
    const id = crypto.randomUUID();
    await tx.query("INSERT INTO conversations (id, brand_id, channel_account_id, contact_phone, contact_user_id, contact_username, contact_name) VALUES ($1, $2, $3, $4, $5, $6, $7)",
      [id, brandId, channelAccountId, phone, userId, m.username ?? null, m.profileName ?? null]);
    conv = { id, lead_id: null };
  } else {
    // Fill in what we learn; never blank out a phone we already know (Meta hides it for username users).
    await tx.query(`UPDATE conversations SET contact_phone = coalesce(contact_phone, $3), contact_user_id = coalesce(contact_user_id, $4),
                    contact_username = coalesce($5, contact_username) WHERE brand_id = $1 AND id = $2`,
      [brandId, conv.id, phone, userId, m.username ?? null]);
  }
  // A lead to work: the open one, or a new or repeat enquiry through the number's source.
  let leadId = conv.lead_id;
  const open = leadId ? (await tx.query<{ outcome: string }>("SELECT outcome FROM leads WHERE brand_id = $1 AND id = $2", [brandId, leadId]))[0]?.outcome === "open" : false;
  // Someone from the team (a reply to a hand-off alert, say) is shown in the Inbox but never becomes a lead.
  if (!open && acct.source_id && !(await isTeamNumber(tx, brandId, phone))) {
    const r = await intakeLead(tx, brandId, { sourceId: acct.source_id, name: m.profileName ?? "", phone: phone ? `+${phone}` : null,
      whatsappUserId: userId, whatsappUsername: m.username ?? null,
      // Without a phone, the user ID's country code is the best hint of where they are.
      countryCode: phone ? null : userId?.slice(0, 2) ?? null,
      fields: { enquiry: m.body.slice(0, 1000) } }, { type: "system", id: `whatsapp:${channelAccountId}` });
    leadId = r.leadId;
  }
  const messageId = crypto.randomUUID();
  await tx.query(
    `INSERT INTO messages (id, brand_id, conversation_id, direction, type, body, payload, wa_message_id, status, created_at)
     VALUES ($8, $1, $2, 'in', $3, $4, $5::text::jsonb, $6, 'received', $7)`,
    [brandId, conv.id, m.type, m.body, JSON.stringify(m.payload ?? null), m.waMessageId, m.at.toISOString(), messageId]);
  await tx.query(
    `UPDATE conversations SET lead_id = coalesce($3, lead_id), contact_name = coalesce($4, contact_name),
            last_message_at = greatest(last_message_at, $5), last_inbound_at = greatest(coalesce(last_inbound_at, $5), $5),
            last_preview = $6, unread = unread + 1 WHERE brand_id = $1 AND id = $2`,
    [brandId, conv.id, leadId, m.profileName ?? null, m.at.toISOString(), previewOf(m.type, m.body)]);
  if (leadId) await tx.query(
    `UPDATE leads SET last_activity_at = now(), whatsapp_user_id = coalesce(whatsapp_user_id, $3), whatsapp_username = coalesce($4, whatsapp_username)
      WHERE brand_id = $1 AND id = $2`, [brandId, leadId, userId, m.username ?? null]);
  if (leadId) {
    // The lead wrote back: Mika's reminders stop, and the lead is no longer KIV (decision 0013).
    await tx.query("UPDATE leads SET kiv_at = NULL WHERE brand_id = $1 AND id = $2 AND kiv_at IS NOT NULL", [brandId, leadId]);
    await tx.query("UPDATE lead_followups SET status = 'replied', stop_reason = 'the lead replied', updated_at = now() WHERE brand_id = $1 AND lead_id = $2 AND status = 'active'", [brandId, leadId]);
  }
  return { conversationId: conv.id, leadId, duplicate: false, messageId };
}

/** A new message from a lead, for Mika's autopilot to consider. */
export interface NewInbound { brandId: string; conversationId: string; messageId: string }

/**
 * Meta tells us when a person's user ID changes (a system message). Their conversation and lead follow the
 * new ID so the next message joins the same thread.
 */
export async function recordUserIdChange(tx: Tx, brandId: string, channelAccountId: string, previous: string, current: string): Promise<boolean> {
  if (!isWhatsAppUserId(previous) || !isWhatsAppUserId(current)) return false;
  const r = await tx.query<{ id: string }>(
    "UPDATE conversations SET contact_user_id = $4 WHERE brand_id = $1 AND channel_account_id = $2 AND contact_user_id = $3 RETURNING id",
    [brandId, channelAccountId, previous, current]);
  await tx.query("UPDATE leads SET whatsapp_user_id = $3 WHERE brand_id = $1 AND whatsapp_user_id = $2", [brandId, previous, current]);
  return r.length > 0;
}

function previewOf(type: string, body: string): string {
  if (body) return body.slice(0, 120);
  return ({ image: "📷 Photo", audio: "🎤 Voice message", video: "🎬 Video", document: "📄 Document", location: "📍 Location", sticker: "Sticker" } as Record<string, string>)[type] ?? type;
}

const ORDER: Record<string, number> = { sending: 0, sent: 1, delivered: 2, read: 3 };

/** Delivery ticks from Meta. Only moves forward (a late "sent" never overrides "read"); "failed" always lands. */
export async function recordStatus(tx: Tx, brandId: string, s: { waMessageId: string; status: string; at: Date; error?: string | null }): Promise<boolean> {
  const cur = (await tx.query<{ id: string; status: string }>("SELECT id, status FROM messages WHERE brand_id = $1 AND wa_message_id = $2 FOR UPDATE", [brandId, s.waMessageId]))[0];
  if (!cur) return false;
  if (s.status !== "failed" && (ORDER[s.status] ?? -1) <= (ORDER[cur.status] ?? -1)) return false;
  if (!["sent", "delivered", "read", "failed"].includes(s.status)) return false;
  await tx.query("UPDATE messages SET status = $3, status_at = $4, error = coalesce($5, error) WHERE brand_id = $1 AND id = $2",
    [brandId, cur.id, s.status, s.at.toISOString(), s.error ?? null]);
  return true;
}

export function windowOpen(lastInboundAt: string | Date | null, now = new Date()): boolean {
  if (!lastInboundAt) return false;
  return now.getTime() - new Date(lastInboundAt).getTime() < WINDOW_HOURS * 3600_000;
}

/** mikaDraft: the text came from a Mika draft, sent unchanged ("as_is") or after changes ("edited"). */
export interface Outgoing { kind: "text"; body: string; mikaDraft?: "as_is" | "edited" | null }
export interface OutgoingTemplate { kind: "template"; name: string; language: string; params: string[]; preview: string }

/** Who to send to: their phone number when we know it, else their user ID (Meta's recipient field). */
export interface PreparedSend { messageId: string; to: string | null; recipient: string | null; phoneNumberId: string | null; wabaId: string | null;
  /** whatsapp_linked: send through the gateway (channelAccountId), not Meta. */
  kind: string; channelAccountId: string }

/** Who may write in a conversation: they can see its lead and may send messages for it. */
async function conversationFor(tx: Tx, access: AccessContext, allCountries: string[], conversationId: string) {
  const scope = leadScope(access, allCountries, 3);
  const c = (await tx.query<{ id: string; lead_id: string | null; last_inbound_at: string | null; contact_phone: string | null; contact_user_id: string | null; phone_number_id: string | null; waba_id: string | null; country_code: string | null; pipeline_id: string | null; unit_id: string | null; status: string; kind: string; channel_account_id: string; link_state: string | null }>(
    `SELECT c.id, c.lead_id, c.last_inbound_at, c.contact_phone, c.contact_user_id, a.phone_number_id, a.waba_id, l.country_code, l.pipeline_id, l.unit_id, a.status, a.kind, a.id AS channel_account_id, a.link_state
       FROM conversations c JOIN channel_accounts a ON a.id = c.channel_account_id LEFT JOIN leads l ON l.id = c.lead_id
      WHERE c.brand_id = $1 AND c.id = $2 AND l.id IS NOT NULL AND ${scope.sql}`,
    [access.brandId, conversationId, ...scope.params]))[0];
  return c ?? null;
}

/** Checks and records an outgoing message as "sending". The caller then calls Meta and marks it sent or failed. */
export async function prepareSend(tx: Tx, access: AccessContext, allCountries: string[], conversationId: string, out: Outgoing | OutgoingTemplate): Promise<PreparedSend> {
  const c = await conversationFor(tx, access, allCountries, conversationId);
  if (!c) throw new ChannelError("Conversation not found.");
  if (c.status !== "active") throw new ChannelError("This WhatsApp number is paused or disconnected.");
  if (!can(access, "messages.send", { country: c.country_code ?? undefined, pipeline: c.pipeline_id ?? undefined, unit: c.unit_id ?? undefined })) throw new ChannelError("You can't send messages here.");
  if (out.kind === "text") {
    const body = out.body.trim();
    if (!body) throw new ChannelError("Write a message.");
    if (body.length > 4096) throw new ChannelError("WhatsApp messages are up to 4,096 characters.");
    if (c.kind !== "whatsapp_linked" && !windowOpen(c.last_inbound_at)) throw new ChannelError("More than 24 hours since their last message: send an approved template instead.");
  } else if (c.kind === "whatsapp_linked") {
    throw new ChannelError("Templates are for official numbers; on a number linked by QR, write a message.");
  }
  if (c.kind === "whatsapp_linked") {
    if (!c.contact_phone) throw new ChannelError("This contact's number isn't known, so a number linked by QR can't write to them.");
    if (c.link_state !== "connected") throw new ChannelError("This number isn't connected to WhatsApp right now. HQ has been told; try again shortly.");
  }
  const id = crypto.randomUUID();
  await tx.query(
    `INSERT INTO messages (id, brand_id, conversation_id, direction, type, body, template_name, payload, status, sent_by, mika_draft)
     VALUES ($1, $2, $3, 'out', $4, $5, $6, $7::text::jsonb, 'sending', $8, $9)`,
    [id, access.brandId, conversationId, out.kind, out.kind === "text" ? out.body.trim() : out.preview, out.kind === "template" ? out.name : null,
     JSON.stringify(out.kind === "template" ? { language: out.language, params: out.params } : null), access.membershipId,
     out.kind === "text" ? out.mikaDraft ?? null : null]);
  await tx.query("UPDATE conversations SET last_message_at = now(), last_preview = $3, unread = 0, mika_handoff_at = NULL WHERE brand_id = $1 AND id = $2",
    [access.brandId, conversationId, (out.kind === "text" ? out.body : `Template: ${out.name}`).slice(0, 120)]);
  if (c.lead_id) await tx.query("UPDATE leads SET last_activity_at = now() WHERE brand_id = $1 AND id = $2", [access.brandId, c.lead_id]);
  await closeHandoffsOnReply(tx, access.brandId, c.lead_id, access.membershipId);
  return { messageId: id, to: c.contact_phone, recipient: c.contact_phone ? null : c.contact_user_id, phoneNumberId: c.phone_number_id, wabaId: c.waba_id, kind: c.kind, channelAccountId: c.channel_account_id };
}

export async function markSent(tx: Tx, brandId: string, messageId: string, waMessageId: string): Promise<void> {
  await tx.query("UPDATE messages SET status = 'sent', wa_message_id = $3, status_at = now() WHERE brand_id = $1 AND id = $2 AND status = 'sending'", [brandId, messageId, waMessageId]);
}

export async function markFailed(tx: Tx, brandId: string, messageId: string, error: string): Promise<void> {
  await tx.query("UPDATE messages SET status = 'failed', error = $3, status_at = now() WHERE brand_id = $1 AND id = $2", [brandId, messageId, error.slice(0, 500)]);
}

export interface ConversationRow {
  id: string; channel_account_id: string; contact_phone: string | null; contact_username: string | null; contact_name: string | null; lead_id: string | null; lead_name: string | null; stage_name: string | null; stage_outcome: string | null; stage_position: number | null;
  owner_name: string | null; last_message_at: string; last_inbound_at: string | null; last_preview: string; unread: number; number_name: string;
  /** whatsapp_cloud (official) or whatsapp_linked (linked by QR) */
  number_kind: string;
}

/** Conversations whose lead this person may see, newest first. */
export async function listConversations(tx: Tx, access: AccessContext, allCountries: string[], f: { mine?: boolean; unread?: boolean; search?: string } = {}): Promise<ConversationRow[]> {
  const params: unknown[] = [access.brandId];
  const where = ["c.brand_id = $1", "l.id IS NOT NULL"];
  if (f.mine) { params.push(access.membershipId); where.push(`l.owner_membership_id = $${params.length}`); }
  if (f.unread) where.push("c.unread > 0");
  if (f.search?.trim()) {
    params.push(`%${f.search.trim().toLowerCase()}%`);
    where.push(`(lower(coalesce(l.name, '')) LIKE $${params.length} OR lower(coalesce(c.contact_name, '')) LIKE $${params.length} OR coalesce(c.contact_phone, '') LIKE $${params.length}
               OR lower(coalesce(c.contact_username, '')) LIKE $${params.length})`);
  }
  const scope = leadScope(access, allCountries, params.length + 1);
  params.push(...scope.params);
  where.push(scope.sql);
  return tx.query<ConversationRow>(
    `SELECT c.id, c.channel_account_id, c.contact_phone, c.contact_username, c.contact_name, c.lead_id, l.name AS lead_name, s.name AS stage_name, s.outcome AS stage_outcome, s.position AS stage_position, coalesce(m.full_name, u.name) AS owner_name,
            c.last_message_at, c.last_inbound_at, c.last_preview, c.unread, a.display_name AS number_name, a.kind AS number_kind
       FROM conversations c JOIN channel_accounts a ON a.id = c.channel_account_id
       LEFT JOIN leads l ON l.id = c.lead_id LEFT JOIN stages s ON s.id = l.stage_id
       LEFT JOIN memberships m ON m.id = l.owner_membership_id LEFT JOIN users u ON u.id = m.user_id
      WHERE ${where.join(" AND ")}
      ORDER BY c.last_message_at DESC LIMIT 200`, params);
}

export interface ThreadMessage { id: string; direction: "in" | "out"; type: string; body: string; template_name: string | null; status: string; error: string | null; created_at: string; sender: string | null }

/** One conversation with its messages, if this person may see its lead; opening it marks it read. */
export async function openConversation(tx: Tx, access: AccessContext, allCountries: string[], conversationId: string) {
  const rows = await listConversations(tx, access, allCountries);
  const conv = rows.find((r) => r.id === conversationId)
    ?? (await tx.query<ConversationRow>(
      `SELECT c.id, c.channel_account_id, c.contact_phone, c.contact_username, c.contact_name, c.lead_id, l.name AS lead_name, s.name AS stage_name, s.outcome AS stage_outcome, s.position AS stage_position, NULL AS owner_name, c.last_message_at, c.last_inbound_at, c.last_preview, c.unread, a.display_name AS number_name, a.kind AS number_kind
         FROM conversations c JOIN channel_accounts a ON a.id = c.channel_account_id LEFT JOIN leads l ON l.id = c.lead_id LEFT JOIN stages s ON s.id = l.stage_id
        WHERE c.brand_id = $1 AND c.id = $2 AND ${leadScope(access, allCountries, 3).sql}`, [access.brandId, conversationId, ...leadScope(access, allCountries, 3).params]))[0];
  if (!conv) return null;
  const messages = await tx.query<ThreadMessage>(
    `SELECT msg.id, msg.direction, msg.type, msg.body, msg.template_name, msg.status, msg.error, msg.created_at,
            CASE WHEN msg.mika_draft = 'autopilot' THEN 'Mika (autopilot)' ELSE coalesce(mm.full_name, uu.name) END AS sender
       FROM messages msg LEFT JOIN memberships mm ON mm.id = msg.sent_by LEFT JOIN users uu ON uu.id = mm.user_id
      WHERE msg.brand_id = $1 AND msg.conversation_id = $2 ORDER BY msg.created_at, msg.id LIMIT 500`, [access.brandId, conversationId]);
  if (conv.unread) await tx.query("UPDATE conversations SET unread = 0 WHERE brand_id = $1 AND id = $2", [access.brandId, conversationId]);
  // A number linked by QR has no 24-hour window and no templates: it writes like a phone.
  const linked = conv.number_kind === "whatsapp_linked";
  const mika = (await tx.query<{ autopilot: boolean; handoff_at: string | null; handoff_reason: string | null; mode: "on" | "off" | null; resume_hours: number }>(
    `SELECT a.mika_autopilot AS autopilot, c.mika_handoff_at AS handoff_at, c.mika_handoff_reason AS handoff_reason, c.mika_mode AS mode, c.mika_resume_hours AS resume_hours
       FROM conversations c JOIN channel_accounts a ON a.id = c.channel_account_id WHERE c.brand_id = $1 AND c.id = $2`, [access.brandId, conversationId]))[0]
    ?? { autopilot: false, handoff_at: null, handoff_reason: null, mode: null, resume_hours: 3 };
  return { conversation: conv, messages, windowOpen: linked || windowOpen(conv.last_inbound_at), linked, mika };
}

/**
 * The conversation with a lead's phone on a number, made if needed, so the team can start with a template.
 * Only for people who may see the lead.
 */
export async function startConversation(tx: Tx, access: AccessContext, allCountries: string[], leadId: string, channelAccountId: string): Promise<string> {
  const scope = leadScope(access, allCountries, 3);
  const lead = (await tx.query<{ phone: string | null; whatsapp_user_id: string | null; whatsapp_username: string | null; name: string }>(
    `SELECT l.phone, l.whatsapp_user_id, l.whatsapp_username, l.name FROM leads l WHERE l.brand_id = $1 AND l.id = $2 AND ${scope.sql}`,
    [access.brandId, leadId, ...scope.params]))[0];
  if (!lead) throw new ChannelError("Lead not found.");
  if (!lead.phone && !lead.whatsapp_user_id) throw new ChannelError("This lead has no WhatsApp number.");
  const acct = (await tx.query<{ id: string }>("SELECT id FROM channel_accounts WHERE brand_id = $1 AND id = $2 AND status = 'active'", [access.brandId, channelAccountId]))[0];
  if (!acct) throw new ChannelError("That WhatsApp number isn't available.");
  const existing = (await tx.query<{ id: string }>(
    "SELECT id FROM conversations WHERE channel_account_id = $1 AND (contact_phone = $2 OR contact_user_id = $3) ORDER BY last_message_at DESC LIMIT 1",
    [channelAccountId, lead.phone, lead.whatsapp_user_id]))[0];
  if (existing) {
    await tx.query("UPDATE conversations SET lead_id = $3 WHERE brand_id = $1 AND id = $2", [access.brandId, existing.id, leadId]);
    return existing.id;
  }
  const id = crypto.randomUUID();
  await tx.query("INSERT INTO conversations (id, brand_id, channel_account_id, contact_phone, contact_user_id, contact_username, contact_name, lead_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
    [id, access.brandId, channelAccountId, lead.phone, lead.whatsapp_user_id, lead.whatsapp_username, lead.name || null, leadId]);
  return id;
}

/** The brand's active WhatsApp numbers. */
export async function listNumbers(tx: Tx, brandId: string): Promise<{ id: string; display_name: string; phone: string; waba_id: string | null; phone_number_id: string | null; status: string; kind: string; link_state: string | null; mika_autopilot: boolean }[]> {
  return tx.query("SELECT id, display_name, phone, waba_id, phone_number_id, status, kind, link_state, mika_autopilot FROM channel_accounts WHERE brand_id = $1 ORDER BY created_at", [brandId]);
}

/** The conversation for a lead, if any (for the lead page). */
export async function conversationForLead(tx: Tx, brandId: string, leadId: string): Promise<string | null> {
  return (await tx.query<{ id: string }>("SELECT id FROM conversations WHERE brand_id = $1 AND lead_id = $2 ORDER BY last_message_at DESC LIMIT 1", [brandId, leadId]))[0]?.id ?? null;
}

/** Which brand and number a webhook is for (no brand chosen yet, so this goes through a narrow database function). */
export async function channelForPhoneNumberId(tx: Tx, phoneNumberId: string): Promise<{ channelAccountId: string; brandId: string } | null> {
  const r = (await tx.query<{ channel_account_id: string; brand_id: string }>("SELECT * FROM channel_for_phone_number_id($1)", [phoneNumberId]))[0];
  return r ? { channelAccountId: r.channel_account_id, brandId: r.brand_id } : null;
}

export async function brandForWaMessage(tx: Tx, waMessageId: string): Promise<string | null> {
  return (await tx.query<{ b: string | null }>("SELECT brand_for_wa_message($1) AS b", [waMessageId]))[0]?.b ?? null;
}

/** Handles one parsed webhook: every message and status lands in its brand; unknown numbers are skipped. */
export async function handleWebhook(db: Database, parsed: { messages: WebhookMessage[]; statuses: WebhookStatus[]; userIdChanges?: WebhookUserIdChange[] }): Promise<{ messages: number; statuses: number; skipped: number; inbound: NewInbound[] }> {
  let messages = 0, statuses = 0, skipped = 0;
  const inbound: NewInbound[] = [];
  for (const m of parsed.messages) {
    const ch = await withBrand(db, {}, (tx) => channelForPhoneNumberId(tx, m.phoneNumberId));
    if (!ch) { skipped++; continue; }
    const r = await withBrand(db, { brandId: ch.brandId }, (tx) => recordInbound(tx, ch.brandId, ch.channelAccountId, m));
    if (!r.duplicate) { messages++; inbound.push({ brandId: ch.brandId, conversationId: r.conversationId, messageId: r.messageId }); }
  }
  for (const c of parsed.userIdChanges ?? []) {
    const ch = await withBrand(db, {}, (tx) => channelForPhoneNumberId(tx, c.phoneNumberId));
    if (!ch) { skipped++; continue; }
    await withBrand(db, { brandId: ch.brandId }, (tx) => recordUserIdChange(tx, ch.brandId, ch.channelAccountId, c.previous, c.current));
  }
  for (const s of parsed.statuses) {
    const brandId = await withBrand(db, {}, (tx) => brandForWaMessage(tx, s.waMessageId));
    if (!brandId) { skipped++; continue; }
    if (await withBrand(db, { brandId }, (tx) => recordStatus(tx, brandId, s))) statuses++;
  }
  return { messages, statuses, skipped, inbound };
}

/** Master Admin: a brand's numbers and pipelines, for the console. */
export async function numbersForConsole(db: Database, masterId: string, brandId: string) {
  return withMaster(db, masterId, async (tx) => ({
    numbers: await tx.query<{ id: string; display_name: string; phone: string; phone_number_id: string | null; waba_id: string | null; status: string; created_at: string; kind: string; link_state: string | null; link_detail: string | null }>(
      "SELECT id, display_name, phone, phone_number_id, waba_id, status, created_at, kind, link_state, link_detail FROM channel_accounts WHERE brand_id = $1 ORDER BY created_at", [brandId]),
    pipelines: await tx.query<{ key: string; name: string }>("SELECT key, name FROM pipelines WHERE brand_id = $1 AND active ORDER BY position", [brandId]),
  }));
}

/** Master Admin: pause, resume or disconnect a number (messages and history stay). */
export async function setNumberStatus(db: Database, masterId: string, brandId: string, channelAccountId: string, status: "active" | "paused" | "disconnected", reason: string): Promise<void> {
  if (!["active", "paused", "disconnected"].includes(status)) throw new ChannelError("Unknown status");
  await withPlatform(db, { masterId, brandId, mode: "write", reason, detail: { action: "whatsapp_status", channel_account_id: channelAccountId, status } }, async (tx) => {
    const r = await tx.query<{ id: string }>("UPDATE channel_accounts SET status = $3 WHERE brand_id = $1 AND id = $2 RETURNING id", [brandId, channelAccountId, status]);
    if (!r.length) throw new ChannelError("Number not found");
    await audit(tx, brandId, { type: "platform", id: masterId }, { entity: "channel_account", entityId: channelAccountId, action: "status", newValue: { status } });
  });
}
