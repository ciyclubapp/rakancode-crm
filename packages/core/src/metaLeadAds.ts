// Meta Instant Forms (lead ads) straight into the CRM (decision 0012).
//
//   1. Connect: a Page admin signs in with Facebook Login for Business (Settings → Lead sources). The code
//      from the pop-up is exchanged for a user token, then a long-lived one; from it we read the Pages they
//      granted, each with its own Page token (a Page token from a long-lived user token does not expire).
//      Our app is subscribed to each Page's `leadgen` webhook, and the Page token is stored sealed.
//   2. Map: each Instant Form on a Page is given a pipeline. That makes it an ordinary lead source of kind
//      `meta_lead_ads`, so routing (branch, owner role, round robin) works as for any other source.
//   3. Receive: Meta calls /api/meta/webhook with only the lead's id. We record it once (leadgen_id is
//      unique; Meta resends), then fetch the answers with the Page token and make the lead. A failure is
//      retried by the every-minute cron with a growing wait; a lead from a form with no pipeline yet waits
//      as `unmapped` and is fetched when the form is given one.
import type { Database, Tx } from "./db";
import { withBrand } from "./db";
import { audit, type Actor } from "./audit";
import { can, type AccessContext } from "./access";
import { intakeLead, IntakeRejected } from "./leads";
import { flattenForm, mapForm } from "./formMapping";
import { MetaError } from "./whatsappApi";
import { seal, open } from "./secretBox";

type Fetch = typeof fetch;

export interface MetaLeadsConfig {
  appId: string;
  appSecret: string;
  /** WHATSAPP_TOKEN_KEY: seals Page tokens before they are stored. */
  tokenKey: string;
  graphVersion: string;
  fetch?: Fetch;
  /** Local tests only: a stand-in for graph.facebook.com. */
  base?: string;
}

export class LeadAdsError extends Error {}

const ID = /^[0-9]{5,25}$/;
const MAX_TRIES = 20;

async function graph<T>(cfg: MetaLeadsConfig, method: "GET" | "POST" | "DELETE", path: string, token: string | null): Promise<T> {
  const f = cfg.fetch ?? fetch;
  const res = await f(`${cfg.base ?? "https://graph.facebook.com"}/${cfg.graphVersion}/${path}`, {
    method, headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  const data = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number; error_user_msg?: string } } & T;
  if (!res.ok || data.error) {
    const e = data.error ?? {};
    throw new MetaError(e.error_user_msg ?? e.message ?? `Meta answered ${res.status}`, e.code, res.status);
  }
  return data;
}

function mayManage(access: AccessContext) {
  if (!access.isOwner && !access.isSuperAdmin && !can(access, "sources.manage")) throw new LeadAdsError("You can't manage this brand's lead sources.");
}

const pageContext = (pageId: string) => `page:${pageId}`;

// ---------- 1. connect ----------

export interface ConnectedPage { pageId: string; name: string; outcome: "connected" | "elsewhere" | "no_access"; }

interface GrantedPage { id: string; name: string; token: string; tasks?: string[] }

/** Code from Facebook Login for Business → the Pages the person shared, each with its token. */
async function fetchGrantedPages(cfg: MetaLeadsConfig, code: string, redirectUri?: string): Promise<GrantedPage[]> {
  if (!cfg.appId || !cfg.appSecret || !cfg.tokenKey) throw new LeadAdsError("Facebook lead ads aren't set up on this server yet.");
  if (!code || code.length > 2000) throw new LeadAdsError("Facebook didn't send a sign-in code. Please try again.");

  // Code → user token → long-lived user token (Page tokens made from it don't expire).
  const t = await graph<{ access_token?: string }>(cfg, "GET",
    `oauth/access_token?${new URLSearchParams({ client_id: cfg.appId, client_secret: cfg.appSecret, code, ...(redirectUri ? { redirect_uri: redirectUri } : {}) })}`, null);
  if (!t.access_token) throw new MetaError("Facebook didn't return an access token.");
  let userToken = t.access_token;
  try {
    const l = await graph<{ access_token?: string }>(cfg, "GET", `oauth/access_token?${new URLSearchParams({
      grant_type: "fb_exchange_token", client_id: cfg.appId, client_secret: cfg.appSecret, fb_exchange_token: userToken })}`, null);
    if (l.access_token) userToken = l.access_token;
  } catch { /* a business token may already be long-lived */ }

  const pages = await graph<{ data?: { id: string; name?: string; access_token?: string; tasks?: string[] }[] }>(
    cfg, "GET", "me/accounts?fields=id,name,access_token,tasks&limit=100", userToken);
  const list = (pages.data ?? []).filter((p) => ID.test(p.id) && p.access_token)
    .map((p) => ({ id: p.id, name: (p.name ?? "").trim().slice(0, 120), token: p.access_token!, tasks: p.tasks }));
  if (!list.length) throw new LeadAdsError("No Facebook Pages were shared. Sign in again and tick the Pages with your Instant Forms.");
  return list;
}

/** Reading leads needs the ADVERTISE task on the Page (admins and advertisers have it). */
const canAdvertise = (p: GrantedPage) => !p.tasks || p.tasks.includes("ADVERTISE") || p.tasks.includes("MANAGE");

/** Connects one Page: subscribes our app to its leads and stores its token sealed. */
async function connectGranted(db: Database, access: AccessContext, p: GrantedPage, cfg: MetaLeadsConfig): Promise<ConnectedPage> {
  if (!canAdvertise(p)) return { pageId: p.id, name: p.name, outcome: "no_access" };
  const elsewhere = await withBrand(db, {}, (tx) => tx.query<{ b: string | null }>("SELECT brand_for_meta_page($1) AS b", [p.id]));
  if (elsewhere[0]?.b && elsewhere[0].b !== access.brandId) return { pageId: p.id, name: p.name, outcome: "elsewhere" };
  await graph(cfg, "POST", `${p.id}/subscribed_apps?subscribed_fields=leadgen`, p.token);
  const cipher = await seal(cfg.tokenKey, p.token, pageContext(p.id));
  await withBrand(db, { brandId: access.brandId, userId: access.userId }, async (tx) => {
    const row = await tx.query<{ id: string }>(
      `INSERT INTO meta_pages (brand_id, page_id, name, token_cipher, status, connected_by, last_error)
       VALUES ($1, $2, $3, $4, 'connected', $5, NULL)
       ON CONFLICT (brand_id, page_id) DO UPDATE SET name = EXCLUDED.name, token_cipher = EXCLUDED.token_cipher, status = 'connected',
         connected_by = EXCLUDED.connected_by, connected_at = now(), last_error = NULL
       RETURNING id`, [access.brandId, p.id, p.name, cipher, access.userId]);
    await audit(tx, access.brandId, { type: "user", id: access.userId }, { entity: "meta_page", entityId: row[0]!.id, action: "connect", newValue: { page_id: p.id, name: p.name } });
  });
  return { pageId: p.id, name: p.name, outcome: "connected" };
}

/**
 * Finishes "Connect Facebook Pages" in one go: connects every Page the person shared (and may advertise on).
 * The screen uses stageMetaPages + connectStagedPages instead, so the person chooses which Pages.
 */
export async function connectMetaPages(db: Database, access: AccessContext, code: string, cfg: MetaLeadsConfig, redirectUri?: string): Promise<ConnectedPage[]> {
  mayManage(access);
  const list = await fetchGrantedPages(cfg, code, redirectUri);
  const out: ConnectedPage[] = [];
  for (const p of list) out.push(await connectGranted(db, access, p, cfg));
  return out;
}

// ---------- 1b. choosing which Pages (0036) ----------

export interface StagedPage { pageId: string; name: string; state: "new" | "connected" | "elsewhere" | "no_access" }

const stageContext = (id: string) => `stage:${id}`;

/** Keeps the Pages Facebook shared, sealed, for 30 minutes, so the person can choose. Nothing is connected yet. */
export async function stageMetaPages(db: Database, access: AccessContext, code: string, cfg: MetaLeadsConfig, redirectUri?: string): Promise<{ sessionId: string; count: number }> {
  mayManage(access);
  const list = await fetchGrantedPages(cfg, code, redirectUri);
  const id = crypto.randomUUID();
  const cipher = await seal(cfg.tokenKey, JSON.stringify(list), stageContext(id));
  await withBrand(db, { brandId: access.brandId, userId: access.userId }, async (tx) => {
    await tx.query("DELETE FROM meta_connect_sessions WHERE brand_id = $1 AND (expires_at < now() OR user_id = $2)", [access.brandId, access.userId]);
    await tx.query("INSERT INTO meta_connect_sessions (id, brand_id, user_id, payload_cipher) VALUES ($1, $2, $3, $4)", [id, access.brandId, access.userId, cipher]);
    await audit(tx, access.brandId, { type: "user", id: access.userId }, { entity: "meta_connect_session", entityId: id, action: "stage", newValue: { pages: list.length } });
  });
  return { sessionId: id, count: list.length };
}

async function openStaged(db: Database, access: AccessContext, sessionId: string, cfg: MetaLeadsConfig): Promise<GrantedPage[]> {
  if (!/^[0-9a-f-]{36}$/.test(sessionId)) throw new LeadAdsError("This list of Pages has expired. Connect with Facebook again.");
  const row = await withBrand(db, { brandId: access.brandId, userId: access.userId }, async (tx) =>
    (await tx.query<{ payload_cipher: string }>(
      "SELECT payload_cipher FROM meta_connect_sessions WHERE brand_id = $1 AND id = $2 AND user_id = $3 AND expires_at > now()",
      [access.brandId, sessionId, access.userId]))[0]);
  if (!row) throw new LeadAdsError("This list of Pages has expired. Connect with Facebook again.");
  return JSON.parse(await open(cfg.tokenKey, row.payload_cipher, stageContext(sessionId))) as GrantedPage[];
}

/** The Pages Facebook shared, with what each one is here (new, already connected, taken elsewhere, no access). Names only. */
export async function stagedPages(db: Database, access: AccessContext, sessionId: string, cfg: MetaLeadsConfig): Promise<StagedPage[]> {
  mayManage(access);
  const list = await openStaged(db, access, sessionId, cfg);
  const mine = await withBrand(db, { brandId: access.brandId, userId: access.userId }, (tx) =>
    tx.query<{ page_id: string }>("SELECT page_id FROM meta_pages WHERE brand_id = $1 AND status = 'connected'", [access.brandId]));
  const connected = new Set(mine.map((m) => m.page_id));
  const out: StagedPage[] = [];
  for (const p of list) {
    let state: StagedPage["state"] = "new";
    if (connected.has(p.id)) state = "connected";
    else if (!canAdvertise(p)) state = "no_access";
    else {
      const e = await withBrand(db, {}, (tx) => tx.query<{ b: string | null }>("SELECT brand_for_meta_page($1) AS b", [p.id]));
      if (e[0]?.b && e[0].b !== access.brandId) state = "elsewhere";
    }
    out.push({ pageId: p.id, name: p.name, state });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Connects only the chosen Pages from a staged list. */
export async function connectStagedPages(db: Database, access: AccessContext, sessionId: string, pageIds: string[], cfg: MetaLeadsConfig): Promise<ConnectedPage[]> {
  mayManage(access);
  const want = new Set(pageIds.filter((x) => typeof x === "string" && ID.test(x)));
  if (!want.size) throw new LeadAdsError("Tick at least one Page.");
  const list = (await openStaged(db, access, sessionId, cfg)).filter((p) => want.has(p.id));
  if (!list.length) throw new LeadAdsError("Those Pages weren't in Facebook's list. Connect with Facebook again.");
  const out: ConnectedPage[] = [];
  for (const p of list) {
    try { out.push(await connectGranted(db, access, p, cfg)); }
    catch (e) { console.error("connect page failed", p.id, e instanceof Error ? e.message : String(e)); out.push({ pageId: p.id, name: p.name, outcome: "no_access" }); }
  }
  return out;
}

export interface MetaPageRow { id: string; page_id: string; name: string; status: string; last_error: string | null; connected_at: string; last_lead_at: string | null }

export async function listMetaPages(tx: Tx, brandId: string): Promise<MetaPageRow[]> {
  return tx.query<MetaPageRow>(
    `SELECT id, page_id, name, status, last_error, connected_at::text, last_lead_at::text FROM meta_pages
      WHERE brand_id = $1 AND status <> 'disconnected' ORDER BY name`, [brandId]);
}

async function pageToken(tx: Tx, brandId: string, pageId: string, cfg: MetaLeadsConfig): Promise<string | null> {
  const r = (await tx.query<{ token_cipher: string | null; status: string }>(
    "SELECT token_cipher, status FROM meta_pages WHERE brand_id = $1 AND page_id = $2", [brandId, pageId]))[0];
  if (!r?.token_cipher || r.status === "disconnected") return null;
  return open(cfg.tokenKey, r.token_cipher, pageContext(pageId));
}

/** Stops leads from a Page: unsubscribes our app (best effort) and forgets the token. Its form sources stay, closed. */
export async function disconnectMetaPage(db: Database, access: AccessContext, pageRowId: string, cfg: MetaLeadsConfig): Promise<void> {
  mayManage(access);
  const ctx = { brandId: access.brandId, userId: access.userId };
  const page = await withBrand(db, ctx, async (tx) => {
    const p = (await tx.query<{ page_id: string }>("SELECT page_id FROM meta_pages WHERE brand_id = $1 AND id = $2 AND status <> 'disconnected'", [access.brandId, pageRowId]))[0];
    return p ? { pageId: p.page_id, token: await pageToken(tx, access.brandId, p.page_id, cfg).catch(() => null) } : null;
  });
  if (!page) throw new LeadAdsError("Page not found.");
  if (page.token) await graph(cfg, "DELETE", `${page.pageId}/subscribed_apps`, page.token).catch(() => undefined);
  await withBrand(db, ctx, async (tx) => {
    await tx.query("UPDATE meta_pages SET status = 'disconnected', token_cipher = NULL WHERE brand_id = $1 AND id = $2", [access.brandId, pageRowId]);
    await tx.query("UPDATE lead_sources SET active = false WHERE brand_id = $1 AND meta_page_id = $2", [access.brandId, page.pageId]);
    await audit(tx, access.brandId, { type: "user", id: access.userId }, { entity: "meta_page", entityId: pageRowId, action: "disconnect", newValue: { page_id: page.pageId } });
  });
}

/** Disconnects several Pages at once. Each one is stopped on its own, so one failure doesn't block the rest. */
export async function disconnectMetaPages(db: Database, access: AccessContext, pageRowIds: string[], cfg: MetaLeadsConfig): Promise<{ done: number; failed: number }> {
  mayManage(access);
  const ids = [...new Set(pageRowIds.filter((x) => typeof x === "string" && /^[0-9a-f-]{36}$/.test(x)))].slice(0, 200);
  if (!ids.length) throw new LeadAdsError("Tick at least one Page.");
  let done = 0, failed = 0;
  for (const id of ids) {
    try { await disconnectMetaPage(db, access, id, cfg); done++; }
    catch (e) { failed++; console.error("disconnect page failed", id, e instanceof Error ? e.message : String(e)); }
  }
  return { done, failed };
}

// ---------- 2. forms ----------

export interface MetaFormRow {
  formId: string; name: string; status: string; leadsCount: number | null;
  /** The pipeline this form's leads go to, if it has been given one. */
  pipelineKey: string | null; sourceId: string | null; waiting: number;
}

/** The Page's Instant Forms, read live from Meta, with the pipeline each one goes to. */
export async function listPageForms(db: Database, access: AccessContext, pageRowId: string, cfg: MetaLeadsConfig): Promise<MetaFormRow[]> {
  const ctx = { brandId: access.brandId, userId: access.userId };
  const { pageId, token, mapped, waiting } = await withBrand(db, ctx, async (tx) => {
    const p = (await tx.query<{ page_id: string }>("SELECT page_id FROM meta_pages WHERE brand_id = $1 AND id = $2 AND status <> 'disconnected'", [access.brandId, pageRowId]))[0];
    if (!p) throw new LeadAdsError("Page not found.");
    const mapped = await tx.query<{ meta_form_id: string; key: string; id: string }>(
      `SELECT s.meta_form_id, pl.key, s.id FROM lead_sources s JOIN pipelines pl ON pl.id = s.pipeline_id
        WHERE s.brand_id = $1 AND s.meta_page_id = $2 AND s.active`, [access.brandId, p.page_id]);
    const waiting = await tx.query<{ form_id: string; n: number }>(
      "SELECT form_id, count(*)::int AS n FROM meta_lead_events WHERE brand_id = $1 AND page_id = $2 AND status = 'unmapped' GROUP BY form_id", [access.brandId, p.page_id]);
    return { pageId: p.page_id, token: await pageToken(tx, access.brandId, p.page_id, cfg), mapped, waiting };
  });
  if (!token) throw new LeadAdsError("This Page needs connecting again.");
  const forms = await graph<{ data?: { id: string; name?: string; status?: string; leads_count?: number }[] }>(
    cfg, "GET", `${pageId}/leadgen_forms?fields=id,name,status,leads_count&limit=100`, token);
  return (forms.data ?? []).filter((f) => ID.test(f.id)).map((f) => {
    const m = mapped.find((x) => x.meta_form_id === f.id);
    return {
      formId: f.id, name: (f.name ?? f.id).slice(0, 160), status: f.status ?? "ACTIVE", leadsCount: f.leads_count ?? null,
      pipelineKey: m?.key ?? null, sourceId: m?.id ?? null, waiting: waiting.find((w) => w.form_id === f.id)?.n ?? 0,
    };
  });
}

/**
 * Gives an Instant Form a pipeline (creating or updating its lead source), or none (closing the source).
 * Leads that waited for this form are queued to be fetched now. Returns the source id, or null.
 */
export async function setFormPipeline(tx: Tx, access: AccessContext,
  f: { pageId: string; formId: string; formName: string; pipelineKey: string | null; ownerRole?: string | null }): Promise<string | null> {
  mayManage(access);
  if (!ID.test(f.pageId) || !ID.test(f.formId)) throw new LeadAdsError("Unknown form.");
  const brandId = access.brandId;
  const page = (await tx.query("SELECT 1 FROM meta_pages WHERE brand_id = $1 AND page_id = $2 AND status <> 'disconnected'", [brandId, f.pageId]))[0];
  if (!page) throw new LeadAdsError("Connect this Facebook Page first.");
  const actor: Actor = { type: "user", id: access.userId };
  const existing = (await tx.query<{ id: string }>("SELECT id FROM lead_sources WHERE brand_id = $1 AND meta_form_id = $2", [brandId, f.formId]))[0];
  if (!f.pipelineKey) {
    if (existing) {
      await tx.query("UPDATE lead_sources SET active = false WHERE brand_id = $1 AND id = $2", [brandId, existing.id]);
      await audit(tx, brandId, actor, { entity: "lead_source", entityId: existing.id, action: "close", newValue: { meta_form_id: f.formId } });
    }
    return null;
  }
  const pipeline = (await tx.query<{ id: string }>("SELECT id FROM pipelines WHERE brand_id = $1 AND key = $2 AND active", [brandId, f.pipelineKey]))[0];
  if (!pipeline) throw new LeadAdsError("Unknown pipeline.");
  const name = `${f.formName.trim().slice(0, 100) || "Instant Form"} (Facebook)`;
  let id: string;
  if (existing) {
    id = existing.id;
    await tx.query("UPDATE lead_sources SET pipeline_id = $3, active = true, owner_role = coalesce($4, owner_role) WHERE brand_id = $1 AND id = $2",
      [brandId, id, pipeline.id, f.ownerRole ?? null]); // the name stays as the person last edited it
    await audit(tx, brandId, actor, { entity: "lead_source", entityId: id, action: "update", newValue: { meta_form_id: f.formId, pipeline: f.pipelineKey } });
  } else {
    id = crypto.randomUUID();
    await tx.query(
      `INSERT INTO lead_sources (id, brand_id, key, name, kind, pipeline_id, owner_role, site, meta_page_id, meta_form_id)
       VALUES ($1, $2, $3, $4, 'meta_lead_ads', $5, $6, 'facebook.com', $7, $8)`,
      [id, brandId, `meta-form-${f.formId}`.slice(0, 61), name, pipeline.id, f.ownerRole ?? null, f.pageId, f.formId]);
    await audit(tx, brandId, actor, { entity: "lead_source", entityId: id, action: "create", newValue: { kind: "meta_lead_ads", meta_form_id: f.formId, pipeline: f.pipelineKey } });
  }
  await tx.query("UPDATE meta_lead_events SET status = 'pending', next_try_at = now() WHERE brand_id = $1 AND form_id = $2 AND status = 'unmapped'", [brandId, f.formId]);
  return id;
}

// ---------- 3. receive ----------

export interface LeadgenChange { pageId: string; formId: string; leadgenId: string; adId: string | null }

/** Reads Meta's Page webhook: only `leadgen` changes, with sane ids. */
export function parseLeadgenWebhook(payload: unknown): LeadgenChange[] {
  const out: LeadgenChange[] = [];
  const p = payload as { object?: string; entry?: { id?: string; changes?: { field?: string; value?: Record<string, unknown> }[] }[] };
  if (p?.object !== "page" || !Array.isArray(p.entry)) return out;
  for (const e of p.entry) {
    for (const c of e.changes ?? []) {
      if (c.field !== "leadgen" || !c.value) continue;
      const v = c.value;
      const pageId = String(v.page_id ?? e.id ?? ""), formId = String(v.form_id ?? ""), leadgenId = String(v.leadgen_id ?? "");
      if (!ID.test(pageId) || !ID.test(formId) || !ID.test(leadgenId)) continue;
      const ad = v.ad_id != null ? String(v.ad_id) : null;
      out.push({ pageId, formId, leadgenId, adId: ad && ID.test(ad) ? ad : null });
    }
  }
  return out;
}

export interface RecordedLeadEvent { brandId: string; eventId: string }

/** Records each lead Meta told us about, once. Returns the new ones that can be fetched now. */
export async function recordLeadgen(db: Database, changes: LeadgenChange[]): Promise<{ queued: RecordedLeadEvent[]; skipped: number }> {
  const queued: RecordedLeadEvent[] = [];
  let skipped = 0;
  for (const c of changes) {
    const brandId = (await withBrand(db, {}, (tx) => tx.query<{ b: string | null }>("SELECT brand_for_meta_page($1) AS b", [c.pageId])))[0]?.b;
    if (!brandId) { skipped++; continue; }
    const id = await withBrand(db, { brandId }, async (tx) => {
      const mapped = (await tx.query("SELECT 1 FROM lead_sources WHERE brand_id = $1 AND meta_form_id = $2 AND active", [brandId, c.formId]))[0];
      const r = await tx.query<{ id: string }>(
        `INSERT INTO meta_lead_events (brand_id, page_id, form_id, leadgen_id, ad_id, status) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (brand_id, leadgen_id) DO NOTHING RETURNING id`,
        [brandId, c.pageId, c.formId, c.leadgenId, c.adId, mapped ? "pending" : "unmapped"]);
      return mapped ? r[0]?.id ?? null : null;
    });
    if (id) queued.push({ brandId, eventId: id });
  }
  return { queued, skipped };
}

/** The lead's answers, as Meta keeps them. */
interface MetaLead {
  id: string; created_time?: string; field_data?: { name?: string; values?: string[] }[];
  ad_id?: string; ad_name?: string; adset_name?: string; campaign_name?: string; form_id?: string; platform?: string; is_organic?: boolean;
}

/** Turns Meta's answers into the CRM's lead: name, phone, email, country, then every other answer as a field. */
export function leadFromMeta(lead: MetaLead): { name: string | null; phone: string | null; email: string | null; countryCode: string | null; fields: Record<string, string> } {
  const answers = (lead.field_data ?? []).filter((f) => f.name).map((f) => ({ label: f.name!, value: (f.values ?? []).join(", ") }));
  const m = mapForm(flattenForm(answers));
  const fields: Record<string, string> = { ...m.fields };
  // Where the lead came from, for the lead page and source reports.
  if (lead.campaign_name) fields.ad_campaign = lead.campaign_name.slice(0, 200);
  if (lead.adset_name) fields.ad_set = lead.adset_name.slice(0, 200);
  if (lead.ad_name) fields.ad_name = lead.ad_name.slice(0, 200);
  if (lead.platform) fields.ad_platform = lead.platform === "ig" ? "Instagram" : lead.platform === "fb" ? "Facebook" : lead.platform;
  if (lead.is_organic) fields.ad_organic = "yes";
  return { name: m.name, phone: m.phone, email: m.email, countryCode: m.countryCode, fields };
}

const backoffMinutes = (tries: number) => Math.min(60, [1, 2, 5, 10, 15, 30][tries - 1] ?? 60);

/**
 * Fetches one recorded lead from Meta and makes (or joins) the CRM lead. Safe to call twice: a done event
 * is left alone. Returns the lead id when it was made.
 */
export async function processLeadEvent(db: Database, brandId: string, eventId: string, cfg: MetaLeadsConfig): Promise<string | null> {
  const ctx = { brandId };
  const ev = await withBrand(db, ctx, async (tx) => {
    const e = (await tx.query<{ page_id: string; form_id: string; leadgen_id: string; status: string; tries: number }>(
      "SELECT page_id, form_id, leadgen_id, status, tries FROM meta_lead_events WHERE brand_id = $1 AND id = $2 FOR UPDATE", [brandId, eventId]))[0];
    if (!e || e.status !== "pending") return null;
    const src = (await tx.query<{ id: string }>("SELECT id FROM lead_sources WHERE brand_id = $1 AND meta_form_id = $2 AND active", [brandId, e.form_id]))[0];
    if (!src) { await tx.query("UPDATE meta_lead_events SET status = 'unmapped' WHERE brand_id = $1 AND id = $2", [brandId, eventId]); return null; }
    // Claim it for a few minutes so the cron and the webhook don't fetch it together.
    await tx.query("UPDATE meta_lead_events SET tries = tries + 1, next_try_at = now() + interval '3 minutes' WHERE brand_id = $1 AND id = $2", [brandId, eventId]);
    let token: string | null = null;
    try { token = await pageToken(tx, brandId, e.page_id, cfg); } catch { token = null; }
    return { ...e, tries: e.tries + 1, sourceId: src.id, token };
  });
  if (!ev) return null;

  const fail = async (message: string, final: boolean, pageBroken = false) => withBrand(db, ctx, async (tx) => {
    const done = final || ev.tries >= MAX_TRIES;
    await tx.query(
      `UPDATE meta_lead_events SET last_error = $3, status = CASE WHEN $4 THEN 'failed' ELSE 'pending' END,
         next_try_at = now() + make_interval(mins => $5) WHERE brand_id = $1 AND id = $2`,
      [brandId, eventId, message.slice(0, 300), done, backoffMinutes(ev.tries)]);
    if (pageBroken) await tx.query("UPDATE meta_pages SET status = 'needs_reconnect', last_error = $3 WHERE brand_id = $1 AND page_id = $2", [brandId, ev.page_id, message.slice(0, 300)]);
    return null;
  });

  if (!ev.token) return fail("This Facebook Page needs connecting again.", false, true);
  let lead: MetaLead;
  try {
    lead = await graph<MetaLead>(cfg, "GET",
      `${ev.leadgen_id}?fields=id,created_time,field_data,ad_id,ad_name,adset_name,campaign_name,form_id,platform,is_organic`, ev.token);
  } catch (e) {
    const code = e instanceof MetaError ? e.code : undefined;
    // 190: the token no longer works (password changed, access removed); the Page must be connected again.
    // Leads keep waiting and are fetched once it is.
    return fail(e instanceof Error ? e.message : String(e), false, code === 190);
  }
  const m = leadFromMeta(lead);
  try {
    return await withBrand(db, ctx, async (tx) => {
      const r = await intakeLead(tx, brandId, { sourceId: ev.sourceId, ...m }, { type: "system", id: `meta-form:${ev.form_id}` });
      await tx.query("UPDATE meta_lead_events SET status = 'done', lead_id = $3, done_at = now(), last_error = NULL WHERE brand_id = $1 AND id = $2", [brandId, eventId, r.leadId]);
      await tx.query("UPDATE meta_pages SET last_lead_at = now(), status = 'connected', last_error = NULL WHERE brand_id = $1 AND page_id = $2", [brandId, ev.page_id]);
      return r.leadId;
    });
  } catch (e) {
    // A lead with neither phone nor email can't be kept; nothing to retry.
    if (e instanceof IntakeRejected) return fail(e.message, true);
    return fail(e instanceof Error ? e.message : String(e), false);
  }
}

/** Leads waiting to be fetched (new ones that failed, or that waited for a pipeline), across brands. */
export async function dueLeadEvents(db: Database): Promise<RecordedLeadEvent[]> {
  const r = await withBrand(db, {}, (tx) => tx.query<{ brand_id: string; id: string }>("SELECT brand_id, id FROM meta_lead_events_due(now())"));
  return r.map((x) => ({ brandId: x.brand_id, eventId: x.id }));
}

/**
 * Brings in a form's leads from the last few days (Meta keeps them 90 days): for the first connection, or
 * to catch up after a Page was disconnected. Leads already in are skipped.
 */
export async function fetchRecentFormLeads(db: Database, access: AccessContext, formId: string, days: number, cfg: MetaLeadsConfig): Promise<{ found: number; added: number }> {
  mayManage(access);
  if (!ID.test(formId)) throw new LeadAdsError("Unknown form.");
  const d = Math.max(1, Math.min(90, Math.floor(days)));
  const ctx = { brandId: access.brandId, userId: access.userId };
  const src = await withBrand(db, ctx, async (tx) => {
    const s = (await tx.query<{ meta_page_id: string }>("SELECT meta_page_id FROM lead_sources WHERE brand_id = $1 AND meta_form_id = $2 AND active", [access.brandId, formId]))[0];
    if (!s) throw new LeadAdsError("Give this form a pipeline first.");
    return { pageId: s.meta_page_id, token: await pageToken(tx, access.brandId, s.meta_page_id, cfg) };
  });
  if (!src.token) throw new LeadAdsError("This Page needs connecting again.");
  const since = Math.floor(Date.now() / 1000) - d * 86400;
  const changes: LeadgenChange[] = [];
  let path = `${formId}/leads?fields=id,ad_id&limit=100&filtering=${encodeURIComponent(JSON.stringify([{ field: "time_created", operator: "GREATER_THAN", value: since }]))}`;
  for (let page = 0; page < 20 && path; page++) {
    const r = await graph<{ data?: { id: string; ad_id?: string }[]; paging?: { cursors?: { after?: string }; next?: string } }>(cfg, "GET", path, src.token);
    for (const l of r.data ?? []) if (ID.test(l.id)) changes.push({ pageId: src.pageId, formId, leadgenId: l.id, adId: l.ad_id && ID.test(l.ad_id) ? l.ad_id : null });
    const after = r.paging?.next ? r.paging.cursors?.after : undefined;
    path = after ? `${path.replace(/&after=[^&]*/, "")}&after=${encodeURIComponent(after)}` : "";
  }
  const { queued } = await recordLeadgen(db, changes);
  let added = 0;
  for (const q of queued) if (await processLeadEvent(db, q.brandId, q.eventId, cfg)) added++;
  await withBrand(db, ctx, (tx) => audit(tx, access.brandId, { type: "user", id: access.userId },
    { entity: "lead_source", entityId: formId, action: "fetch_recent", newValue: { days: d, found: changes.length, added } }));
  return { found: changes.length, added };
}

/** Counts for the Lead sources screen: leads waiting for a pipeline and leads that couldn't be fetched. */
export async function leadAdsProblems(tx: Tx, brandId: string): Promise<{ unmapped: number; failed: number; retrying: number }> {
  const r = (await tx.query<{ unmapped: number; failed: number; retrying: number }>(
    `SELECT count(*) FILTER (WHERE status = 'unmapped')::int AS unmapped,
            count(*) FILTER (WHERE status = 'failed' AND received_at > now() - interval '7 days')::int AS failed,
            count(*) FILTER (WHERE status = 'pending' AND tries > 0)::int AS retrying
       FROM meta_lead_events WHERE brand_id = $1`, [brandId]))[0]!;
  return r;
}
