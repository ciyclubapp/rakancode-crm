// WhatsApp numbers linked by QR (decision 0009): the Master Admin adds the number to a brand, the gateway
// (Go, in a Cloudflare Container) links it when someone scans the QR on that phone, and reports back
// messages, receipts and connection changes. This file reads and writes the database only; the HTTP
// calls to the gateway are in GatewayApi, passed in by the web app.
import type { Tx, Database } from "./db";
import { withPlatform, withBrand, withMaster } from "./db";
import { audit, type Actor } from "./audit";
import { addSource, normalisePhone } from "./leads";
import { recordInbound, recordStatus, brandForWaMessage, ChannelError, type NewInbound } from "./whatsapp";
import { closeHandoffsOnReply } from "./handoffs";
import { brandPackage, hasFeature } from "./packages";
import type { AccessContext } from "./access";
import { can } from "./access";

// ---------------------------------------------------------------- the gateway's API, as the CRM sees it
export type LinkMethod = "qr" | "code";
export interface GatewayLinkView { account_id: string; phone: string; state: string; jid?: string; qr?: string; pair_code?: string; detail?: string; since?: string }
export interface GatewayApi {
  link(accountId: string, phone: string, method: LinkMethod): Promise<GatewayLinkView>;
  view(accountId: string): Promise<GatewayLinkView | null>;
  unlink(accountId: string): Promise<void>;
  send(accountId: string, to: string, text: string): Promise<string>;
}
export class GatewayError extends Error {}

/** A GatewayApi over any fetch (the Durable Object stub in production, a plain URL in local tests). */
export function gatewayClient(doFetch: (path: string, init?: RequestInit) => Promise<Response>, key: string): GatewayApi {
  const call = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    let res: Response;
    try {
      res = await doFetch(path, { ...init, headers: { "content-type": "application/json", "x-gateway-key": key, ...(init.headers ?? {}) } });
    } catch (e) {
      throw new GatewayError(`The WhatsApp gateway isn't reachable (${e instanceof Error ? e.message : String(e)}).`);
    }
    const j = await res.json().catch(() => ({})) as T & { error?: string };
    if (!res.ok) throw new GatewayError(j.error ? `WhatsApp gateway: ${j.error}` : `The WhatsApp gateway answered ${res.status}.`);
    return j;
  };
  return {
    link: (id, phone, method) => call(`/links/${id}/link`, { method: "POST", body: JSON.stringify({ phone, method }) }),
    view: async (id) => { try { return await call<GatewayLinkView>(`/links/${id}`); } catch (e) { if (e instanceof GatewayError && /unknown number/.test(e.message)) return null; throw e; } },
    unlink: async (id) => { await call(`/links/${id}/unlink`, { method: "POST" }); },
    send: async (id, to, text) => (await call<{ message_id: string }>(`/links/${id}/send`, { method: "POST", body: JSON.stringify({ to, text }) })).message_id,
  };
}

/** Verifies the gateway's signature header ("sha256=" + hex HMAC-SHA256 of the raw body). */
export async function verifyGatewaySignature(secret: string, rawBody: string, header: string | null): Promise<boolean> {
  if (!header?.startsWith("sha256=") || secret.length < 32) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  const want = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  const got = header.slice(7);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

// ---------------------------------------------------------------- adding a number (Master Admin)
export interface NewLinkedNumber { displayName: string; phone: string; pipelineKey?: string | null }

/** Adds a number to link by QR inside a transaction that may write numbers (Master Admin or number admin). */
async function insertLinkedNumber(tx: Tx, brandId: string, n: NewLinkedNumber, actor: Actor): Promise<string> {
  const phone = normalisePhone(n.phone, "60");
  if (!phone) throw new ChannelError("Enter the number with its country code, e.g. +60 10-810 6870.");
  if (!hasFeature(await brandPackage(tx, brandId), "linked_numbers")) throw new ChannelError("Linking numbers by QR comes with the Business package and above.");
  if ((await tx.query<{ ok: boolean }>("SELECT EXISTS (SELECT 1 FROM never_link_numbers_check($1)) AS ok", [phone]))[0]?.ok) {
    throw new ChannelError("This number must never be linked by QR (it is on the never-link list, e.g. a Meta Verified number).");
  }
  // Across brands: a number live on the official API, or already linked, can't be linked again.
  const clash = (await tx.query<{ kind: string }>("SELECT * FROM phone_in_use($1)", [phone]))[0];
  if (clash?.kind === "whatsapp_cloud") throw new ChannelError("This number is connected through the official Cloud API, so it can't also be linked by QR.");
  if (clash) throw new ChannelError("This number is already added for linking.");
  const limits = (await tx.query<{ limits: Record<string, unknown> }>("SELECT p.limits FROM brands b JOIN packages p ON p.id = b.package_id WHERE b.id = $1", [brandId]))[0]!.limits;
  const used = (await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM channel_accounts WHERE brand_id = $1 AND status <> 'disconnected'", [brandId]))[0]!.n;
  let max: number | null = typeof limits.chat_accounts === "number" ? limits.chat_accounts : null;
  if (limits.chat_accounts === "per_branch") max = 1 + (await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM units WHERE brand_id = $1 AND status <> 'closed' AND type <> 'hq'", [brandId]))[0]!.n;
  if (max !== null && used >= max) throw new ChannelError(`This brand's package allows ${max} chat number${max === 1 ? "" : "s"}.`);
  const pipeline = n.pipelineKey
    ? (await tx.query<{ key: string }>("SELECT key FROM pipelines WHERE brand_id = $1 AND key = $2 AND active", [brandId, n.pipelineKey]))[0]
    : (await tx.query<{ key: string }>("SELECT key FROM pipelines WHERE brand_id = $1 AND active ORDER BY position LIMIT 1", [brandId]))[0];
  if (!pipeline) throw new ChannelError("The brand needs a pipeline first.");
  const key = `whatsapp-${phone}`;
  const existing = (await tx.query<{ id: string }>("SELECT id FROM lead_sources WHERE brand_id = $1 AND key = $2", [brandId, key]))[0];
  const sourceId = existing?.id ?? await addSource(tx, brandId, { key, name: `WhatsApp ${n.displayName.trim()}`, kind: "chat", pipelineKey: pipeline.key }, actor);
  const id = crypto.randomUUID();
  await tx.query(
    `INSERT INTO channel_accounts (id, brand_id, kind, display_name, phone, source_id, connected_by, link_state, link_state_at)
     VALUES ($1, $2, 'whatsapp_linked', $3, $4, $5, $6, 'unlinked', now())`,
    [id, brandId, n.displayName.trim() || "WhatsApp", phone, sourceId, actor.id]);
  await audit(tx, brandId, actor, { entity: "channel_account", entityId: id, action: "add_linked", newValue: { phone, pipeline: pipeline.key } });
  return id;
}

/** Master Admin adds a number that will be linked by QR (Platform console). Nothing is linked yet. */
export async function addLinkedNumber(db: Database, masterId: string, brandId: string, n: NewLinkedNumber, reason: string): Promise<string> {
  return withPlatform(db, { masterId, brandId, mode: "write", reason, detail: { action: "add_linked_whatsapp", phone: normalisePhone(n.phone, "60") } },
    (tx) => insertLinkedNumber(tx, brandId, n, { type: "platform", id: masterId }));
}

// ---------------------------------------------------------------- the brand's own number admins
/** Marks this transaction as allowed to write this brand's numbers, after checking "Manage WhatsApp numbers". */
export async function asNumberAdmin(tx: Tx, access: AccessContext): Promise<void> {
  if (!can(access, "whatsapp.manage")) throw new ChannelError("You can't manage this brand's WhatsApp numbers.");
  await tx.query("SELECT set_config('app.number_admin', $1, true)", [access.brandId]);
}

/** A number admin adds a number to link by QR in their brand's Settings. */
export async function brandAddLinkedNumber(tx: Tx, access: AccessContext, n: NewLinkedNumber): Promise<string> {
  await asNumberAdmin(tx, access);
  return insertLinkedNumber(tx, access.brandId, n, { type: "user", id: access.userId });
}

/** A number admin starts or ends a link: checks and audits, then the caller talks to the gateway. */
export async function brandLinkedNumber(tx: Tx, access: AccessContext, accountId: string, what: "link" | "unlink" | "view"): Promise<LinkedNumberRow> {
  if (!can(access, "whatsapp.manage")) throw new ChannelError("You can't manage this brand's WhatsApp numbers.");
  const r = (await tx.query<LinkedNumberRow>(
    "SELECT id, display_name, phone, status, link_state, link_detail, link_state_at FROM channel_accounts WHERE brand_id = $1 AND id = $2 AND kind = 'whatsapp_linked'",
    [access.brandId, accountId]))[0];
  if (!r) throw new ChannelError("Number not found.");
  if (what === "link" && r.status !== "active") throw new ChannelError("This number is paused or disconnected.");
  if (what === "link" && (await tx.query<{ ok: boolean }>("SELECT EXISTS (SELECT 1 FROM never_link_numbers_check($1)) AS ok", [r.phone]))[0]?.ok) {
    throw new ChannelError("This number must never be linked by QR.");
  }
  if (what !== "view") await audit(tx, access.brandId, { type: "user", id: access.userId }, { entity: "channel_account", entityId: accountId, action: what });
  return r;
}

export interface LinkedNumberRow { id: string; display_name: string; phone: string; status: string; link_state: string | null; link_detail: string | null; link_state_at: string | null }

/** Master Admin: one linked number of a brand (for the linking page). */
export async function linkedNumberForConsole(db: Database, masterId: string, brandId: string, accountId: string): Promise<LinkedNumberRow | null> {
  return withMaster(db, masterId, async (tx) => (await tx.query<LinkedNumberRow>(
    `SELECT id, display_name, phone, status, link_state, link_detail, link_state_at FROM channel_accounts
      WHERE brand_id = $1 AND id = $2 AND kind = 'whatsapp_linked'`, [brandId, accountId]))[0] ?? null);
}

/** Master Admin action on a linked number, logged with a reason; the gateway call is made by `run`. */
export async function linkedNumberAction<T>(db: Database, masterId: string, brandId: string, accountId: string, what: "link" | "unlink", reason: string, run: (row: LinkedNumberRow) => Promise<T>): Promise<T> {
  const row = await withPlatform(db, { masterId, brandId, mode: "write", reason, detail: { action: `whatsapp_${what}`, channel_account_id: accountId } }, async (tx) => {
    const r = (await tx.query<LinkedNumberRow>(
      "SELECT id, display_name, phone, status, link_state, link_detail, link_state_at FROM channel_accounts WHERE brand_id = $1 AND id = $2 AND kind = 'whatsapp_linked'",
      [brandId, accountId]))[0];
    if (!r) throw new ChannelError("Number not found.");
    if (what === "link" && r.status !== "active") throw new ChannelError("This number is paused or disconnected: resume it first.");
    if (what === "link" && (await tx.query("SELECT 1 FROM never_link_numbers WHERE phone = $1", [r.phone])).length) throw new ChannelError("This number must never be linked by QR.");
    await audit(tx, brandId, { type: "platform", id: masterId }, { entity: "channel_account", entityId: accountId, action: what });
    return r;
  });
  return run(row);
}

// ---------------------------------------------------------------- reports from the gateway
export interface GatewayEvent {
  kind: "message" | "receipt" | "connection"; account_id: string; at?: string;
  message_id?: string; direction?: "in" | "out"; phone?: string; lid?: string; push_name?: string; type?: string; text?: string;
  message_ids?: string[]; status?: string;
  state?: string; jid?: string; detail?: string;
}
/** A number that needs a person (scan again, or check the phone). */
export interface LinkAlert { brandId: string; accountId: string; phone: string; displayName: string; state: string; detail: string }

const LINK_STATES = new Set(["pairing", "linked", "connected", "disconnected", "logged_out", "banned", "wrong_number", "error", "unlinked"]);
const ALERT_NOW = new Set(["logged_out", "banned", "wrong_number"]);

/** A message typed on the phone itself: shown in the thread as sent by the team (no person named). */
async function recordFromPhone(tx: Tx, brandId: string, accountId: string, e: GatewayEvent): Promise<boolean> {
  const phone = (e.phone ?? "").replace(/\D/g, "");
  if (!phone || !e.message_id) return false;
  if ((await tx.query("SELECT 1 FROM messages WHERE wa_message_id = $1", [e.message_id])).length) return false;
  const conv = (await tx.query<{ id: string; lead_id: string | null }>(
    "SELECT id, lead_id FROM conversations WHERE brand_id = $1 AND channel_account_id = $2 AND contact_phone = $3", [brandId, accountId, phone]))[0];
  if (!conv) return false; // a chat the CRM doesn't hold yet: started on the phone, not a lead
  const at = e.at ? new Date(e.at) : new Date();
  await tx.query(
    `INSERT INTO messages (brand_id, conversation_id, direction, type, body, payload, wa_message_id, status, created_at)
     VALUES ($1, $2, 'out', $3, $4, '{"from_phone":true}'::jsonb, $5, 'sent', $6)`,
    [brandId, conv.id, e.type ?? "text", (e.text ?? "").slice(0, 4096), e.message_id, at.toISOString()]);
  await tx.query("UPDATE conversations SET last_message_at = greatest(last_message_at, $3), last_preview = $4, mika_handoff_at = NULL WHERE brand_id = $1 AND id = $2",
    [brandId, conv.id, at.toISOString(), (e.text || e.type || "").slice(0, 120)]);
  if (conv.lead_id) await tx.query("UPDATE leads SET last_activity_at = now() WHERE brand_id = $1 AND id = $2", [brandId, conv.lead_id]);
  await closeHandoffsOnReply(tx, brandId, conv.lead_id, null);
  return true;
}

/**
 * Applies a batch of gateway reports. Repeats are harmless (message ids are unique). Returns the numbers
 * that need a person right away (logged out, banned, wrong phone scanned).
 */
export async function handleGatewayEvents(db: Database, events: GatewayEvent[]): Promise<{ applied: number; skipped: number; alerts: LinkAlert[]; inbound: NewInbound[] }> {
  let applied = 0, skipped = 0;
  const inbound: NewInbound[] = [];
  const receipts: { id: string; status: string; at: Date }[] = [];
  const alerts: LinkAlert[] = [];
  for (const e of events) {
    if (!e || typeof e.account_id !== "string" || !/^[0-9a-f-]{36}$/.test(e.account_id)) { skipped++; continue; }
    if (e.kind === "receipt") {
      // Collected and applied together after the loop: one database round per brand, not two per message
      // (a read receipt can name dozens of messages, and the gateway waits for the answer).
      for (const id of e.message_ids ?? []) receipts.push({ id, status: e.status ?? "", at: e.at ? new Date(e.at) : new Date() });
      continue;
    }
    const acct = (await withBrand(db, {}, (tx) => tx.query<{ brand_id: string; phone: string; status: string }>("SELECT * FROM linked_account($1)", [e.account_id])))[0];
    if (!acct) { skipped++; continue; }
    const brandId = acct.brand_id;
    if (e.kind === "message") {
      if (acct.status !== "active" || !e.message_id) { skipped++; continue; }
      if (e.direction === "out") {
        if (await withBrand(db, { brandId }, (tx) => recordFromPhone(tx, brandId, e.account_id, e))) applied++; else skipped++;
        continue;
      }
      const phone = (e.phone ?? "").replace(/\D/g, "");
      if (!phone) { skipped++; continue; } // hidden number with no known phone: nothing to file it under
      const r = await withBrand(db, { brandId }, (tx) => recordInbound(tx, brandId, e.account_id, {
        waMessageId: e.message_id!, from: phone, profileName: e.push_name || null, at: e.at ? new Date(e.at) : new Date(),
        type: e.type || "text", body: (e.text ?? "").slice(0, 4096), payload: { gateway: true, type: e.type },
      }));
      if (r.duplicate) skipped++; else { applied++; inbound.push({ brandId, conversationId: r.conversationId, messageId: r.messageId }); }
    } else if (e.kind === "connection") {
      const state = String(e.state ?? "");
      if (!LINK_STATES.has(state)) { skipped++; continue; }
      const info = await withBrand(db, { brandId }, async (tx) => {
        const cur = (await tx.query<{ link_state: string | null; display_name: string }>("SELECT link_state, display_name FROM channel_accounts WHERE id = $1", [e.account_id]))[0];
        await tx.query(
          `UPDATE channel_accounts SET link_state = $2, link_detail = $3, link_state_at = $4,
                  link_alerted_at = CASE WHEN $5 THEN now() WHEN $2 = 'connected' THEN NULL ELSE link_alerted_at END
            WHERE brand_id = $1 AND id = $6`,
          [brandId, state, (e.detail ?? "").slice(0, 500) || null, (e.at ? new Date(e.at) : new Date()).toISOString(), ALERT_NOW.has(state), e.account_id]);
        if (cur?.link_state !== state) {
          await audit(tx, brandId, { type: "system", id: "whatsapp-gateway" }, {
            entity: "channel_account", entityId: e.account_id, action: "link_state", field: "link_state", oldValue: cur?.link_state ?? null, newValue: state,
          });
        }
        return cur;
      });
      applied++;
      if (ALERT_NOW.has(state) && info?.link_state !== state) {
        alerts.push({ brandId, accountId: e.account_id, phone: acct.phone, displayName: info?.display_name ?? acct.phone, state, detail: e.detail ?? "" });
      }
    } else {
      skipped++;
    }
  }
  if (receipts.length) {
    const ids = [...new Set(receipts.map((r) => r.id))].slice(0, 2000);
    const owners = await withBrand(db, {}, (tx) => tx.query<{ id: string; b: string | null }>(
      "SELECT id, brand_for_wa_message(id) AS b FROM unnest($1::text[]) AS id", [ids]));
    const byBrand = new Map<string, typeof receipts>();
    const brandOf = new Map(owners.map((o) => [o.id, o.b]));
    for (const r of receipts) {
      const b = brandOf.get(r.id);
      if (!b) { skipped++; continue; }
      if (!byBrand.has(b)) byBrand.set(b, []);
      byBrand.get(b)!.push(r);
    }
    for (const [brandId, list] of byBrand) {
      applied += await withBrand(db, { brandId }, async (tx) => {
        let n = 0;
        for (const r of list) if (await recordStatus(tx, brandId, { waMessageId: r.id, status: r.status, at: r.at })) n++;
        return n;
      });
    }
  }
  return { applied, skipped, alerts, inbound };
}

/** The 5-minute check: numbers down for 10+ minutes that nobody was told about yet. Marks them told. */
export async function linkedAlertsDue(db: Database): Promise<LinkAlert[]> {
  const due = await withBrand(db, {}, (tx) => tx.query<{ id: string; brand_id: string }>("SELECT * FROM linked_alerts_due()"));
  const out: LinkAlert[] = [];
  for (const d of due) {
    const r = await withBrand(db, { brandId: d.brand_id }, (tx) => tx.query<{ phone: string; display_name: string; link_state: string; link_detail: string | null }>(
      "UPDATE channel_accounts SET link_alerted_at = now() WHERE brand_id = $1 AND id = $2 RETURNING phone, display_name, link_state, link_detail", [d.brand_id, d.id]));
    if (r[0]) out.push({ brandId: d.brand_id, accountId: d.id, phone: r[0].phone, displayName: r[0].display_name, state: r[0].link_state, detail: r[0].link_detail ?? "" });
  }
  return out;
}

/** Who to tell about a number: the brand's owners and the platform's Master Admins (emails). */
export async function linkAlertRecipients(db: Database, brandId: string): Promise<{ email: string; name: string }[]> {
  return withBrand(db, { brandId }, (tx) => tx.query<{ email: string; name: string }>(
    `SELECT DISTINCT u.email, coalesce(m.full_name, u.name) AS name FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.brand_id = $1 AND m.active AND m.is_owner
     UNION
     SELECT u.email, u.name FROM platform_master_emails() u`, [brandId]));
}
