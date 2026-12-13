// "Connect WhatsApp": a brand connects its own official number through Meta's Embedded Signup
// (decision 0009, "Who connects numbers"). Rakancode is a Meta Tech Provider, so every brand gets its own
// business token for its own WhatsApp Business Account. Steps after the pop-up, all server to server:
//   1. exchange the code for the business token (the code lives 30 seconds, so this runs first),
//   2. read the number from Meta with that token (proves the brand really gave us that number),
//   3. subscribe our app to the WABA's webhooks,
//   4. register the number for Cloud API with a two-step PIN we choose (skipped for coexistence numbers,
//      which stay on the WhatsApp Business app and need no register),
//   5. store the token and PIN sealed (secretBox) and add the number, with an audit row.
// Nothing is stored until Meta has said yes to every step.
import type { Database, Tx } from "./db";
import { withBrand } from "./db";
import { audit, type Actor } from "./audit";
import { addSource, normalisePhone } from "./leads";
import { ChannelError } from "./whatsapp";
import { MetaError } from "./whatsappApi";
import type { AccessContext } from "./access";
import { can } from "./access";
import { asNumberAdmin } from "./whatsappLinked";
import { seal } from "./secretBox";

type Fetch = typeof fetch;

export interface SignupConfig {
  appId: string;
  appSecret: string;
  /** WHATSAPP_TOKEN_KEY: seals the business token and PIN before they are stored. */
  tokenKey: string;
  graphVersion: string;
  fetch?: Fetch;
  /** Local tests only: a stand-in for graph.facebook.com. */
  base?: string;
}

export interface SignupResult {
  code: string;
  wabaId: string;
  phoneNumberId: string;
  businessId?: string | null;
  /** The pop-up's finish event; FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING means coexistence (no register). */
  event?: string | null;
  pipelineKey?: string | null;
}

const ID = /^[0-9]{5,25}$/;

async function graph<T>(cfg: SignupConfig, method: "GET" | "POST", path: string, token: string | null, body?: unknown): Promise<T> {
  const f = cfg.fetch ?? fetch;
  const res = await f(`${cfg.base ?? "https://graph.facebook.com"}/${cfg.graphVersion}/${path}`, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number; error_subcode?: number; error_user_msg?: string } } & T;
  if (!res.ok || data.error) {
    const e = data.error ?? {};
    throw new MetaError(e.error_user_msg ?? e.message ?? `Meta answered ${res.status}`, e.code, res.status);
  }
  return data;
}

/** Checks before the pop-up's code is used: permission, package limit, pipeline, and the number isn't elsewhere. */
async function preflight(tx: Tx, access: AccessContext, pipelineKey: string | null | undefined, phone: string | null) {
  await asNumberAdmin(tx, access);
  const brandId = access.brandId;
  if (phone) {
    const clash = (await tx.query<{ kind: string }>("SELECT * FROM phone_in_use($1)", [phone]))[0];
    if (clash?.kind === "whatsapp_linked") throw new ChannelError("This number is linked by QR. Unlink it in Settings first, then connect it here.");
    if (clash) throw new ChannelError("This number is already connected.");
  }
  const limits = (await tx.query<{ limits: Record<string, unknown> }>("SELECT p.limits FROM brands b JOIN packages p ON p.id = b.package_id WHERE b.id = $1", [brandId]))[0]!.limits;
  const used = (await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM channel_accounts WHERE brand_id = $1 AND status <> 'disconnected'", [brandId]))[0]!.n;
  let max: number | null = typeof limits.chat_accounts === "number" ? limits.chat_accounts : null;
  if (limits.chat_accounts === "per_branch") max = 1 + (await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM units WHERE brand_id = $1 AND status <> 'closed' AND type <> 'hq'", [brandId]))[0]!.n;
  if (max !== null && used >= max) throw new ChannelError(`Your package allows ${max} chat number${max === 1 ? "" : "s"}.`);
  const pipeline = pipelineKey
    ? (await tx.query<{ key: string }>("SELECT key FROM pipelines WHERE brand_id = $1 AND key = $2 AND active", [brandId, pipelineKey]))[0]
    : (await tx.query<{ key: string }>("SELECT key FROM pipelines WHERE brand_id = $1 AND active ORDER BY position LIMIT 1", [brandId]))[0];
  if (!pipeline) throw new ChannelError("Add a pipeline first, so new chats have somewhere to go.");
  return pipeline.key;
}

/** A 6-digit two-step verification PIN, random. */
function newPin(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000;
  return String(n).padStart(6, "0");
}

/**
 * Finishes "Connect WhatsApp" for the signed-in person's brand. Returns the new channel account id.
 * Throws ChannelError (our checks) or MetaError (Meta said no); nothing is stored in either case.
 */
export async function connectWithEmbeddedSignup(db: Database, access: AccessContext, r: SignupResult, cfg: SignupConfig): Promise<string> {
  if (!can(access, "whatsapp.manage")) throw new ChannelError("You can't manage this brand's WhatsApp numbers.");
  if (!cfg.appId || !cfg.appSecret || !cfg.tokenKey) throw new ChannelError("Connect WhatsApp isn't set up on this server yet.");
  if (!r.code || r.code.length > 2000) throw new ChannelError("Meta didn't send a sign-in code. Please try again.");
  if (!ID.test(r.wabaId) || !ID.test(r.phoneNumberId)) throw new ChannelError("Meta didn't say which number was chosen. Please try again and finish all the steps.");
  const ctx = { brandId: access.brandId, userId: access.userId };
  const actor: Actor = { type: "user", id: access.userId };

  // Cheap checks first, so a brand at its limit doesn't register a number it can't use.
  await withBrand(db, ctx, (tx) => preflight(tx, access, r.pipelineKey, null));

  // 1. Code → business token (the code expires after 30 seconds).
  const q = new URLSearchParams({ client_id: cfg.appId, client_secret: cfg.appSecret, code: r.code });
  const t = await graph<{ access_token?: string }>(cfg, "GET", `oauth/access_token?${q}`, null);
  const token = t.access_token;
  if (!token) throw new MetaError("Meta didn't return an access token.");

  // 2. The number, read with the brand's own token.
  const num = await graph<{ display_phone_number?: string; verified_name?: string; id?: string }>(
    cfg, "GET", `${r.phoneNumberId}?fields=display_phone_number,verified_name`, token);
  const phone = normalisePhone(num.display_phone_number ?? "", "60");
  if (!phone) throw new MetaError("Meta didn't return the number's phone digits.");
  const name = (num.verified_name ?? "").trim().slice(0, 80) || "WhatsApp";
  await withBrand(db, ctx, (tx) => preflight(tx, access, r.pipelineKey, phone));

  // 3. Webhooks for this WABA come to our app.
  await graph(cfg, "POST", `${r.wabaId}/subscribed_apps`, token, {});

  // 4. Register for Cloud API, unless it's a coexistence number that stays on the Business app.
  const coexistence = r.event === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING";
  let pin: string | null = null;
  if (!coexistence) {
    pin = newPin();
    try {
      await graph(cfg, "POST", `${r.phoneNumberId}/register`, token, { messaging_product: "whatsapp", pin });
    } catch (e) {
      if (e instanceof MetaError) throw new MetaError(`Meta couldn't switch this number on for the API: ${e.message}`, e.code, e.status);
      throw e;
    }
  }

  // 5. Store it, sealed, and add the number.
  const tokenCipher = await seal(cfg.tokenKey, token, `waba:${r.wabaId}`);
  const pinCipher = pin ? await seal(cfg.tokenKey, pin, `pin:${r.phoneNumberId}`) : null;
  try {
    return await store(db, ctx, access, actor, r, phone, name, tokenCipher, pinCipher, coexistence);
  } catch (e) {
    // waba_tokens_one_brand: a WABA belongs to one workspace only.
    if (e instanceof Error && /waba_tokens_one_brand/.test(e.message)) throw new ChannelError("This WhatsApp Business Account is already connected to another workspace.");
    throw e;
  }
}

async function store(db: Database, ctx: { brandId: string; userId: string }, access: AccessContext, actor: Actor, r: SignupResult,
  phone: string, name: string, tokenCipher: string, pinCipher: string | null, coexistence: boolean): Promise<string> {
  return withBrand(db, ctx, async (tx) => {
    const pipelineKey = await preflight(tx, access, r.pipelineKey, phone);
    await tx.query(
      `INSERT INTO waba_tokens (brand_id, waba_id, token_cipher, business_id, connected_by) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (brand_id, waba_id) DO UPDATE SET token_cipher = EXCLUDED.token_cipher, business_id = EXCLUDED.business_id,
         connected_by = EXCLUDED.connected_by, updated_at = now()`,
      [access.brandId, r.wabaId, tokenCipher, r.businessId && ID.test(r.businessId) ? r.businessId : null, access.userId]);
    const key = `whatsapp-${phone}`;
    const existing = (await tx.query<{ id: string }>("SELECT id FROM lead_sources WHERE brand_id = $1 AND key = $2", [access.brandId, key]))[0];
    const sourceId = existing?.id ?? await addSource(tx, access.brandId, { key, name: `WhatsApp ${name}`, kind: "chat", pipelineKey }, actor);
    const id = crypto.randomUUID();
    await tx.query(
      `INSERT INTO channel_accounts (id, brand_id, kind, display_name, phone, phone_number_id, waba_id, source_id, connected_by, connected_via, pin_cipher)
       VALUES ($1, $2, 'whatsapp_cloud', $3, $4, $5, $6, $7, $8, 'embedded_signup', $9)`,
      [id, access.brandId, name, phone, r.phoneNumberId, r.wabaId, sourceId, access.userId, pinCipher]);
    await audit(tx, access.brandId, actor, {
      entity: "channel_account", entityId: id, action: "connect",
      newValue: { phone, phone_number_id: r.phoneNumberId, waba_id: r.wabaId, via: "embedded_signup", coexistence, pipeline: pipelineKey },
    });
    return id;
  });
}

/** The sealed business token for a WABA of this brand, or null (then the server-wide WHATSAPP_TOKEN is used). */
export async function wabaTokenSealed(tx: Tx, brandId: string, wabaId: string | null): Promise<string | null> {
  if (!wabaId) return null;
  return (await tx.query<{ token_cipher: string }>("SELECT token_cipher FROM waba_tokens WHERE brand_id = $1 AND waba_id = $2", [brandId, wabaId]))[0]?.token_cipher ?? null;
}
