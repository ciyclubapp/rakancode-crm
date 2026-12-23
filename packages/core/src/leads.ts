// Leads: pipelines from templates, sources with secret links, intake (with merging of repeat
// enquiries and routing to a person), stage moves and notes. Every change writes an audit row and a
// lead event in the same transaction as the change.
import type { Tx } from "./db";
import { audit, type Actor } from "./audit";
import { assertWithinLimit } from "./packages";

// ---------- phones and emails ----------

/**
 * A phone as digits with the country code (60123456789). Accepts +60 12-345 6789, 0060…, 012-345 6789
 * (local, using the country's calling code) and 60123456789. Returns null if it cannot be a phone number.
 */
/** A WhatsApp business-scoped user ID: country code, a period, then letters and digits (e.g. MY.1349120865530274). */
export function isWhatsAppUserId(v: string): boolean {
  return /^[A-Z]{2}(\.[A-Z]{2,5})?\.[A-Za-z0-9]{1,128}$/.test(v);
}

export function normalisePhone(raw: string | null | undefined, callingCode: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  let d = trimmed.replace(/[^0-9]/g, "");
  if (!d) return null;
  if (trimmed.startsWith("+")) { /* already international */ }
  else if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith(callingCode) && d.length >= callingCode.length + 7) { /* already has the code */ }
  else if (d.startsWith("0")) d = callingCode + d.slice(1);
  else d = callingCode + d;
  return /^[0-9]{8,15}$/.test(d) ? d : null;
}

export function normaliseEmail(raw: string | null | undefined): string | null {
  const e = raw?.trim().toLowerCase();
  return e && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) ? e : null;
}

// ---------- pipeline templates ----------

export interface StageTemplate { key: string; name: string; ownerRole?: string; requiredFields?: string[]; outcome?: "open" | "won" | "lost" }
export interface FieldTemplate {
  key: string; label: string; type?: "text" | "number" | "date" | "choice" | "file" | "money"; choices?: string[]; sensitive?: boolean;
  /** Other form keys that mean this field (exact, lower_snake_case). */
  aliases?: string[];
  /** Regular expression tried on form keys no field claims exactly. Fields earlier in the list win. */
  match?: string;
}

const ENQUIRY: FieldTemplate = { key: "enquiry", label: "Enquiry message", aliases: ["message", "enquiry_message", "mesej"], match: "message|enquiry|inquiry|comment|question|remark|mesej" };
const POSTCODE: FieldTemplate = { key: "postcode", label: "Postcode", aliases: ["postal_code", "zip", "poskod"], match: "postcode|postal|zip|poskod" };
const STATE: FieldTemplate = { key: "state", label: "State", aliases: ["negeri"], match: "^state|negeri" };
const AREA: FieldTemplate = { key: "area", label: "Area or town", aliases: ["town", "city", "location", "bandar"], match: "^(city|town|area|bandar|location)" };
export interface PipelineTemplate { key: string; name: string; stages: StageTemplate[]; fields: FieldTemplate[] }

const LOST: StageTemplate = { key: "lost", name: "Not going ahead", outcome: "lost" };

export const PIPELINE_TEMPLATES: Record<string, PipelineTemplate> = {
  /** Every new brand starts with this one. */
  basic: {
    key: "leads", name: "Leads",
    stages: [
      { key: "new", name: "New", ownerRole: "sales" }, { key: "contacted", name: "Contacted", ownerRole: "sales" },
      { key: "qualified", name: "Qualified", ownerRole: "sales" }, { key: "won", name: "Won", outcome: "won" }, LOST,
    ],
    fields: [ENQUIRY],
  },
  /** CIY.Club: people interested in a licence (sublicensees). */
  ciyclub_b2b: {
    key: "b2b", name: "Licensing (B2B)",
    stages: [
      { key: "new", name: "New", ownerRole: "sales" }, { key: "contacted", name: "Contacted", ownerRole: "sales" },
      { key: "engaged", name: "Engaged", ownerRole: "sales" }, { key: "presentation_booked", name: "Presentation booked", ownerRole: "sales" },
      { key: "presentation_done", name: "Presentation done", ownerRole: "sales" }, { key: "proposal_requested", name: "Proposal requested", ownerRole: "sales" },
      { key: "proposal_sent", name: "Proposal sent", ownerRole: "sales", requiredFields: ["proposal_file", "proposal_amount"] },
      { key: "booking_fee_received", name: "Booking fee received", ownerRole: "sales" },
      { key: "signed", name: "Signed", ownerRole: "ops", outcome: "won" }, LOST,
    ],
    fields: [
      { key: "business_opportunity", label: "Business opportunity of interest", match: "opportunit|peluang" },
      { key: "investment_level", label: "Investment level", match: "invest|budget|modal|pelabur" },
      { key: "funding_plan", label: "Funding plan", match: "fund|financ|pembiayaan" },
      { key: "start_timeline", label: "Start timeline", match: "timeline|when.*start|start.*when|bila" },
      { key: "background", label: "Background", match: "background|occupation|profession|pekerjaan|latar" },
      { key: "decision_maker", label: "Decision maker", match: "decision" },
      { key: "preferred_location", label: "Preferred city or state", aliases: ["preferred_city", "preferred_city_or_state", "preferred_state"], match: "preferred|interested_?location|lokasi" },
      { key: "reason_for_interest", label: "Reason for interest", match: "reason|why|sebab" },
      { key: "date_of_birth", label: "Date of birth", type: "date", aliases: ["dob", "birthday"], match: "birth|lahir" },
      { key: "city", label: "City", aliases: ["town", "bandar"], match: "^(city|town|bandar)" }, STATE, POSTCODE,
      { key: "proposal_file", label: "Proposal (PDF)", type: "file" },
      { key: "proposal_amount", label: "Proposal amount", type: "money", sensitive: true },
    ],
  },
  /** CIY.Club: parents enquiring about classes and trial classes. */
  ciyclub_b2c: {
    key: "b2c", name: "Parents (B2C)",
    stages: [
      { key: "new", name: "New", ownerRole: "sales" }, { key: "contacted", name: "Contacted", ownerRole: "sales" },
      { key: "trial_booked", name: "Trial booked", ownerRole: "sales" }, { key: "trial_done", name: "Trial done", ownerRole: "sales" },
      { key: "enrolled", name: "Enrolled", ownerRole: "sales", outcome: "won" }, LOST,
    ],
    fields: [
      { key: "child_name", label: "Child's name", aliases: ["nama_anak"], match: "(child|kid|student|anak).*(name|nama)|(name|nama).*(child|kid|student|anak)" },
      { key: "child_age", label: "Child's age", type: "number", aliases: ["age", "umur"], match: "age|umur" },
      { key: "interest", label: "Interest", match: "interest|programme|program|minat" },
      POSTCODE, AREA, STATE,
      { key: "preferred_day", label: "Preferred day or time", match: "preferred_?(day|time)|day|hari|masa" },
      ENQUIRY,
    ],
  },
  /** CIY.Club: people applying to be coaches. Handled by Operations. */
  ciyclub_coach: {
    key: "coach", name: "Coach applications",
    stages: [
      { key: "new", name: "New", ownerRole: "ops" }, { key: "contacted", name: "Contacted", ownerRole: "ops" },
      { key: "interview", name: "Interview", ownerRole: "ops" }, { key: "offered", name: "Offered", ownerRole: "ops" },
      { key: "joined", name: "Joined", ownerRole: "ops", outcome: "won" }, LOST,
    ],
    fields: [POSTCODE, AREA, STATE],
  },
};

/** Adds a pipeline from a template (or returns the existing one with that key). Counts against the package. */
export async function addPipeline(tx: Tx, brandId: string, templateId: keyof typeof PIPELINE_TEMPLATES | string, actor: Actor): Promise<string> {
  const t = PIPELINE_TEMPLATES[templateId];
  if (!t) throw new Error(`Unknown pipeline template ${templateId}`);
  const existing = await tx.query<{ id: string }>("SELECT id FROM pipelines WHERE brand_id = $1 AND key = $2", [brandId, t.key]);
  if (existing[0]) return existing[0].id;
  await assertWithinLimit(tx, brandId, "pipelines");
  const position = ((await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM pipelines WHERE brand_id = $1", [brandId]))[0]?.n ?? 0) + 1;
  const id = crypto.randomUUID();
  await tx.query("INSERT INTO pipelines (id, brand_id, key, name, position) VALUES ($1, $2, $3, $4, $5)", [id, brandId, t.key, t.name, position]);
  for (const [i, s] of t.stages.entries()) {
    await tx.query(
      "INSERT INTO stages (brand_id, pipeline_id, key, name, position, owner_role, required_fields, outcome) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
      [brandId, id, s.key, s.name, i + 1, s.ownerRole ?? null, s.requiredFields ?? [], s.outcome ?? "open"]);
  }
  for (const [i, f] of t.fields.entries()) {
    await tx.query(
      "INSERT INTO pipeline_fields (brand_id, pipeline_id, key, label, type, choices, sensitive, position, aliases, match_pattern) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
      [brandId, id, f.key, f.label, f.type ?? "text", f.choices ?? [], f.sensitive ?? false, i + 1, f.aliases ?? [], f.match ?? null]);
  }
  await audit(tx, brandId, actor, { entity: "pipeline", entityId: id, action: "create", newValue: { template: templateId, key: t.key } });
  return id;
}

// ---------- sources and secret links ----------

export interface NewSource {
  key: string; name: string; kind: "form" | "meta_lead_ads" | "import" | "manual" | "chat";
  pipelineKey: string; countryCode?: string | null; unitId?: string | null; ownerRole?: string | null; site?: string | null;
}

export async function addSource(tx: Tx, brandId: string, s: NewSource, actor: Actor): Promise<string> {
  const p = await tx.query<{ id: string }>("SELECT id FROM pipelines WHERE brand_id = $1 AND key = $2", [brandId, s.pipelineKey]);
  if (!p[0]) throw new Error(`No pipeline ${s.pipelineKey}`);
  const id = crypto.randomUUID();
  await tx.query(
    `INSERT INTO lead_sources (id, brand_id, key, name, kind, pipeline_id, country_code, unit_id, owner_role, site)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [id, brandId, s.key, s.name, s.kind, p[0].id, s.countryCode ?? null, s.unitId ?? null, s.ownerRole ?? null, s.site ?? null]);
  await audit(tx, brandId, actor, { entity: "lead_source", entityId: id, action: "create", newValue: { key: s.key, kind: s.kind, pipeline: s.pipelineKey } });
  return id;
}

/** Edits a source's label, its note ("site") and, for website forms, its pipeline. The key and secret link never change. */
export async function updateSource(tx: Tx, brandId: string, sourceId: string,
  patch: { name: string; site: string | null; pipelineKey?: string | null }, actor: Actor): Promise<void> {
  const name = patch.name.trim().slice(0, 120);
  if (!name) throw new Error("Give the source a name.");
  const site = patch.site?.trim().slice(0, 200) || null;
  const cur = await tx.query<{ kind: string; name: string; site: string | null }>("SELECT kind, name, site FROM lead_sources WHERE brand_id = $1 AND id = $2", [brandId, sourceId]);
  if (!cur[0]) throw new Error("Source not found");
  let pipelineId: string | null = null;
  if (patch.pipelineKey && cur[0].kind === "form") {
    const p = await tx.query<{ id: string }>("SELECT id FROM pipelines WHERE brand_id = $1 AND key = $2 AND active", [brandId, patch.pipelineKey]);
    if (!p[0]) throw new Error("That pipeline doesn't exist.");
    pipelineId = p[0].id;
  }
  await tx.query("UPDATE lead_sources SET name = $3, site = $4, pipeline_id = coalesce($5, pipeline_id) WHERE brand_id = $1 AND id = $2", [brandId, sourceId, name, site, pipelineId]);
  await audit(tx, brandId, actor, { entity: "lead_source", entityId: sourceId, action: "update",
    oldValue: { name: cur[0].name, site: cur[0].site }, newValue: { name, site, pipeline: patch.pipelineKey ?? undefined } });
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function newToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Makes (or replaces) a source's secret link. The token is returned once, to be shown once; only its
 * hash is stored, so the old link stops working at once.
 */
export async function newSourceLink(tx: Tx, brandId: string, sourceId: string, actor: Actor): Promise<string> {
  const token = newToken();
  const r = await tx.query<{ id: string }>(
    `UPDATE lead_sources SET link_hash = $3, link_hint = $4, link_created_at = now(), link_created_by = $5
      WHERE brand_id = $1 AND id = $2 RETURNING id`,
    [brandId, sourceId, await sha256Hex(token), token.slice(-4), actor.type === "user" ? actor.id ?? null : null]);
  if (!r[0]) throw new Error("Source not found");
  await audit(tx, brandId, actor, { entity: "lead_source", entityId: sourceId, action: "new_link", newValue: { hint: token.slice(-4) } });
  return token;
}

/** Which brand and source a secret link belongs to, or null. Safe to call before any brand is chosen. */
export async function sourceForToken(tx: Tx, token: string): Promise<{ sourceId: string; brandId: string } | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const r = await tx.query<{ source_id: string; brand_id: string }>("SELECT source_id, brand_id FROM source_for_link($1)", [await sha256Hex(token)]);
  return r[0] ? { sourceId: r[0].source_id, brandId: r[0].brand_id } : null;
}

// ---------- intake ----------

export interface IncomingLead {
  sourceId: string;
  name?: string | null; phone?: string | null; email?: string | null;
  countryCode?: string | null;                 // if the form asked for it
  /** WhatsApp business-scoped user ID and username, for people who message without showing their number. */
  whatsappUserId?: string | null; whatsappUsername?: string | null;
  fields?: Record<string, unknown>;            // keys of the pipeline's fields; anything else goes to fields.extra
}
export interface IntakeResult { leadId: string; outcome: "created" | "merged" }

export class IntakeRejected extends Error {}

/**
 * Picks the person: the pipeline's "New leads go to" person (not for branch leads); else someone with the role for that
 * branch, pipeline, country or the whole brand (narrowest first, then fewest open leads); else the brand owner.
 */
async function chooseOwner(tx: Tx, brandId: string, role: string | null, country: string, unitId: string | null, pipelineId: string): Promise<string | null> {
  if (!unitId) {
    const named = await tx.query<{ id: string }>(
      `SELECT m.id FROM pipelines p JOIN memberships m ON m.id = p.lead_owner_id AND m.brand_id = p.brand_id
        WHERE p.brand_id = $1 AND p.id = $2 AND m.active AND m.available_for_leads AND (m.ends_on IS NULL OR m.ends_on >= current_date)`, [brandId, pipelineId]);
    if (named[0]) return named[0].id;
  }
  if (role) {
    const r = await tx.query<{ id: string }>(
      `SELECT m.id FROM memberships m
         JOIN role_assignments a ON a.membership_id = m.id AND a.role_id = $2 AND a.ended_at IS NULL AND (a.ends_on IS NULL OR a.ends_on >= current_date)
        WHERE m.brand_id = $1 AND m.active AND m.available_for_leads AND (m.ends_on IS NULL OR m.ends_on >= current_date)
          AND (a.scope_type = 'brand' OR (a.scope_type = 'country' AND a.scope_id = $3) OR (a.scope_type = 'unit' AND a.scope_id = $4)
               OR (a.scope_type = 'pipeline' AND a.scope_id = $5))
        ORDER BY (a.scope_type = 'unit') DESC, (a.scope_type = 'pipeline') DESC, (a.scope_type = 'country') DESC,
                 (SELECT count(*) FROM leads l WHERE l.brand_id = $1 AND l.owner_membership_id = m.id AND l.outcome = 'open'), m.created_at
        LIMIT 1`, [brandId, role, country, unitId ?? "", pipelineId]);
    if (r[0]) return r[0].id;
  }
  const owner = await tx.query<{ id: string }>("SELECT id FROM memberships WHERE brand_id = $1 AND is_owner AND active ORDER BY created_at LIMIT 1", [brandId]);
  return owner[0]?.id ?? null;
}

export async function intakeLead(tx: Tx, brandId: string, input: IncomingLead, actor: Actor): Promise<IntakeResult> {
  const src = (await tx.query<{ id: string; kind: string; pipeline_id: string; country_code: string | null; unit_id: string | null; owner_role: string | null; active: boolean }>(
    "SELECT id, kind, pipeline_id, country_code, unit_id, owner_role, active FROM lead_sources WHERE brand_id = $1 AND id = $2", [brandId, input.sourceId]))[0];
  if (!src || !src.active) throw new IntakeRejected("Unknown or closed lead source");

  const brand = (await tx.query<{ head_country: string | null; status: string }>("SELECT head_country, status FROM brands WHERE id = $1", [brandId]))[0];
  if (!brand || brand.status === "closed") throw new IntakeRejected("This account is closed");
  const wanted = input.countryCode?.trim().toUpperCase() || src.country_code || brand?.head_country || "";
  const country = (await tx.query<{ code: string; calling_code: string }>(
    "SELECT code, calling_code FROM countries WHERE brand_id = $1 AND code = $2 AND status <> 'closed'", [brandId, wanted]))[0]
    ?? (await tx.query<{ code: string; calling_code: string }>(
      "SELECT code, calling_code FROM countries WHERE brand_id = $1 AND code = $2", [brandId, brand?.head_country ?? ""]))[0];
  if (!country) throw new IntakeRejected("The brand has no country for this lead");

  const phone = normalisePhone(input.phone, country.calling_code);
  const email = normaliseEmail(input.email);
  const waUser = input.whatsappUserId && isWhatsAppUserId(input.whatsappUserId) ? input.whatsappUserId : null;
  const waName = input.whatsappUsername?.trim().slice(0, 100) || null;
  if (!phone && !email && !waUser) throw new IntakeRejected("A phone number or an email is needed");

  const defs = await tx.query<{ key: string; aliases: string[]; match_pattern: string | null }>(
    "SELECT key, aliases, match_pattern FROM pipeline_fields WHERE pipeline_id = $1 ORDER BY position", [src.pipeline_id]);
  const fields: Record<string, unknown> = {};
  const extra: Record<string, unknown> = {};
  const incoming = Object.entries(input.fields ?? {}).filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => [k, typeof v === "string" ? v.trim().slice(0, 4000) : v] as const);
  const claimed = new Set<string>();
  const claim = (fieldKey: string, k: string, v: unknown) => { if (fields[fieldKey] === undefined) { fields[fieldKey] = v; claimed.add(k); } };
  for (const [k, v] of incoming) { const d = defs.find((f) => f.key === k); if (d) claim(d.key, k, v); }                   // exact key
  for (const [k, v] of incoming) { if (claimed.has(k)) continue; const d = defs.find((f) => fields[f.key] === undefined && f.aliases.includes(k)); if (d) claim(d.key, k, v); }
  for (const [k, v] of incoming) {
    if (claimed.has(k)) continue;
    const d = defs.find((f) => {
      if (fields[f.key] !== undefined || !f.match_pattern) return false;
      try { return new RegExp(f.match_pattern, "i").test(k); } catch { return false; }
    });
    if (d) claim(d.key, k, v);
  }
  for (const [k, v] of incoming) if (!claimed.has(k)) extra[k] = v;
  if (Object.keys(extra).length) fields.extra = extra;
  const name = (input.name ?? "").trim().slice(0, 200);

  // A repeat enquiry joins the open lead for the same person in the same pipeline.
  const match = (await tx.query<{ id: string; name: string; phone: string | null; email: string | null; fields: Record<string, unknown> }>(
    `SELECT id, name, phone, email, fields FROM leads
      WHERE brand_id = $1 AND pipeline_id = $2 AND outcome = 'open' AND ((phone = $3) OR (email = $4) OR (whatsapp_user_id = $5))
      ORDER BY created_at LIMIT 1 FOR UPDATE`, [brandId, src.pipeline_id, phone, email, waUser]))[0];

  if (match) {
    // Fill gaps only: what the team already has is never overwritten by a form.
    const merged = { ...fields, ...match.fields };
    const priorExtra = (match.fields.extra ?? {}) as Record<string, unknown>;
    if (fields.extra || match.fields.extra) merged.extra = { ...(fields.extra as object), ...priorExtra };
    await tx.query(
      `UPDATE leads SET name = CASE WHEN name = '' THEN $3 ELSE name END, phone = coalesce(phone, $4), email = coalesce(email, $5),
              whatsapp_user_id = coalesce(whatsapp_user_id, $7), whatsapp_username = coalesce($8, whatsapp_username),
              fields = $6::text::jsonb, last_activity_at = now(), updated_at = now() WHERE brand_id = $1 AND id = $2`,
      [brandId, match.id, name, phone, email, JSON.stringify(merged), waUser, waName]);
    await tx.query("INSERT INTO lead_events (brand_id, lead_id, kind, actor_type, actor_id, data) VALUES ($1, $2, 'repeat_enquiry', $3, $4, $5::text::jsonb)",
      [brandId, match.id, actor.type, actor.id ?? null, JSON.stringify({ source_id: src.id, name, phone, email, fields })]);
    await audit(tx, brandId, actor, { entity: "lead", entityId: match.id, action: "repeat_enquiry", newValue: { source_id: src.id } });
    return { leadId: match.id, outcome: "merged" };
  }

  const first = (await tx.query<{ id: string; owner_role: string | null }>(
    "SELECT id, owner_role FROM stages WHERE pipeline_id = $1 ORDER BY position LIMIT 1", [src.pipeline_id]))[0];
  if (!first) throw new IntakeRejected("The pipeline has no stages");
  const owner = await chooseOwner(tx, brandId, src.owner_role ?? first.owner_role, country.code, src.unit_id, src.pipeline_id);
  const id = crypto.randomUUID();
  await tx.query(
    `INSERT INTO leads (id, brand_id, pipeline_id, stage_id, country_code, unit_id, owner_membership_id, source_id, name, phone, email, fields, whatsapp_user_id, whatsapp_username)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::text::jsonb, $13, $14)`,
    [id, brandId, src.pipeline_id, first.id, country.code, src.unit_id, owner, src.id, name, phone, email, JSON.stringify(fields), waUser, waName]);
  await tx.query("INSERT INTO lead_events (brand_id, lead_id, kind, actor_type, actor_id, data) VALUES ($1, $2, 'arrived', $3, $4, $5::text::jsonb)",
    [brandId, id, actor.type, actor.id ?? null, JSON.stringify({ source_id: src.id, owner_membership_id: owner })]);
  await audit(tx, brandId, actor, { entity: "lead", entityId: id, action: "create", newValue: { source_id: src.id, country: country.code, owner } });
  // Mika's first contact (decision 0013): new leads from forms, in pipelines that have it switched on.
  if (phone && (src.kind === "form" || src.kind === "meta_lead_ads")) {
    const on = (await tx.query<{ first_contact: boolean }>("SELECT first_contact FROM pipelines WHERE brand_id = $1 AND id = $2", [brandId, src.pipeline_id]))[0]?.first_contact;
    if (on) await tx.query("INSERT INTO lead_followups (brand_id, lead_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [brandId, id]);
  }
  return { leadId: id, outcome: "created" };
}

// ---------- working a lead ----------

export class MissingFields extends Error {
  constructor(public fields: string[]) { super(`Fill in first: ${fields.join(", ")}`); }
}

export async function moveStage(tx: Tx, brandId: string, leadId: string, stageKey: string, actor: Actor): Promise<void> {
  const lead = (await tx.query<{ pipeline_id: string; stage_id: string; fields: Record<string, unknown> }>(
    "SELECT pipeline_id, stage_id, fields FROM leads WHERE brand_id = $1 AND id = $2 FOR UPDATE", [brandId, leadId]))[0];
  if (!lead) throw new Error("Lead not found");
  const to = (await tx.query<{ id: string; required_fields: string[]; outcome: "open" | "won" | "lost" }>(
    "SELECT id, required_fields, outcome FROM stages WHERE pipeline_id = $1 AND key = $2", [lead.pipeline_id, stageKey]))[0];
  if (!to) throw new Error(`No stage ${stageKey} in this pipeline`);
  if (to.id === lead.stage_id) return;
  const missing = to.required_fields.filter((k) => lead.fields[k] === undefined || lead.fields[k] === null || lead.fields[k] === "");
  if (missing.length) throw new MissingFields(missing);
  await tx.query("UPDATE leads SET stage_id = $3, outcome = $4, updated_at = now(), last_activity_at = now() WHERE brand_id = $1 AND id = $2",
    [brandId, leadId, to.id, to.outcome]);
  await tx.query("INSERT INTO lead_events (brand_id, lead_id, kind, actor_type, actor_id, data) VALUES ($1, $2, 'stage', $3, $4, $5::text::jsonb)",
    [brandId, leadId, actor.type, actor.id ?? null, JSON.stringify({ from: lead.stage_id, to: to.id, key: stageKey })]);
  await audit(tx, brandId, actor, { entity: "lead", entityId: leadId, action: "stage", field: "stage_id", oldValue: lead.stage_id, newValue: to.id });
}

/** `auto`: the CRM wrote it while a person did something else, so it isn't a follow-up of theirs (lead colours). */
export async function addNote(tx: Tx, brandId: string, leadId: string, text: string, actor: Actor, auto = false): Promise<void> {
  const t = text.trim();
  if (!t) return;
  const r = await tx.query<{ id: string }>("UPDATE leads SET last_activity_at = now() WHERE brand_id = $1 AND id = $2 RETURNING id", [brandId, leadId]);
  if (!r[0]) throw new Error("Lead not found");
  await tx.query("INSERT INTO lead_events (brand_id, lead_id, kind, actor_type, actor_id, data) VALUES ($1, $2, 'note', $3, $4, $5::text::jsonb)",
    [brandId, leadId, actor.type, actor.id ?? null, JSON.stringify({ text: t.slice(0, 4000), ...(auto ? { auto: true } : {}) })]);
  await audit(tx, brandId, actor, { entity: "lead", entityId: leadId, action: "note" });
}

export async function setLeadField(tx: Tx, brandId: string, leadId: string, key: string, value: unknown, actor: Actor): Promise<void> {
  const lead = (await tx.query<{ pipeline_id: string; fields: Record<string, unknown> }>(
    "SELECT pipeline_id, fields FROM leads WHERE brand_id = $1 AND id = $2 FOR UPDATE", [brandId, leadId]))[0];
  if (!lead) throw new Error("Lead not found");
  const known = await tx.query<{ key: string }>("SELECT key FROM pipeline_fields WHERE pipeline_id = $1 AND key = $2", [lead.pipeline_id, key]);
  if (!known[0]) throw new Error(`No field ${key} in this pipeline`);
  const old = lead.fields[key];
  const fields = { ...lead.fields, [key]: value };
  if (value === null || value === "") delete fields[key];
  await tx.query("UPDATE leads SET fields = $3::text::jsonb, updated_at = now(), last_activity_at = now() WHERE brand_id = $1 AND id = $2",
    [brandId, leadId, JSON.stringify(fields)]);
  await tx.query("INSERT INTO lead_events (brand_id, lead_id, kind, actor_type, actor_id, data) VALUES ($1, $2, 'field', $3, $4, $5::text::jsonb)",
    [brandId, leadId, actor.type, actor.id ?? null, JSON.stringify({ key })]);
  await audit(tx, brandId, actor, { entity: "lead", entityId: leadId, action: "update", field: `fields.${key}`, oldValue: old ?? null, newValue: value ?? null });
}

/** Hands someone's open leads to colleagues by the usual routing (used when a person leaves). */
export async function reassignOpenLeads(tx: Tx, brandId: string, fromMembershipId: string, actor: Actor): Promise<number> {
  const open = await tx.query<{ id: string; country_code: string; unit_id: string | null; owner_role: string | null; source_role: string | null; pipeline_id: string }>(
    `SELECT l.id, l.pipeline_id, l.country_code, l.unit_id, s.owner_role, src.owner_role AS source_role
       FROM leads l JOIN stages s ON s.id = l.stage_id LEFT JOIN lead_sources src ON src.id = l.source_id
      WHERE l.brand_id = $1 AND l.owner_membership_id = $2 AND l.outcome = 'open' FOR UPDATE OF l`, [brandId, fromMembershipId]);
  for (const l of open) {
    const to = await chooseOwner(tx, brandId, l.source_role ?? l.owner_role, l.country_code, l.unit_id, l.pipeline_id);
    await tx.query("UPDATE leads SET owner_membership_id = $3, updated_at = now() WHERE brand_id = $1 AND id = $2", [brandId, l.id, to]);
    await tx.query("INSERT INTO lead_events (brand_id, lead_id, kind, actor_type, actor_id, data) VALUES ($1, $2, 'owner', $3, $4, $5::text::jsonb)",
      [brandId, l.id, actor.type, actor.id ?? null, JSON.stringify({ from: fromMembershipId, to, reason: "left the team" })]);
    await audit(tx, brandId, actor, { entity: "lead", entityId: l.id, action: "reassign", field: "owner_membership_id", oldValue: fromMembershipId, newValue: to });
  }
  return open.length;
}

// ---------- "New leads go to" ----------

export interface PipelineOwner { id: string; key: string; name: string; lead_owner_id: string | null }

/** Each pipeline with its "New leads go to" person, and the people who can be chosen. */
export async function leadOwnerSettings(tx: Tx, brandId: string): Promise<{ pipelines: PipelineOwner[]; people: { id: string; name: string }[] }> {
  const pipelines = await tx.query<PipelineOwner>("SELECT id, key, name, lead_owner_id FROM pipelines WHERE brand_id = $1 AND active ORDER BY position", [brandId]);
  const people = await tx.query<{ id: string; name: string }>(
    `SELECT m.id, coalesce(m.full_name, u.name) AS name FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.brand_id = $1 AND m.active AND (m.ends_on IS NULL OR m.ends_on >= current_date) ORDER BY 2`, [brandId]);
  return { pipelines, people };
}

/** Sets or clears the person new leads of a pipeline go to. The caller checks permission. Existing leads don't move. */
export async function setLeadOwner(tx: Tx, brandId: string, pipelineId: string, membershipId: string | null, actor: Actor): Promise<void> {
  const p = (await tx.query<{ lead_owner_id: string | null }>("SELECT lead_owner_id FROM pipelines WHERE brand_id = $1 AND id = $2 AND active FOR UPDATE", [brandId, pipelineId]))[0];
  if (!p) throw new Error("Unknown pipeline.");
  if (membershipId && !(await tx.query("SELECT 1 FROM memberships WHERE brand_id = $1 AND id = $2 AND active", [brandId, membershipId]))[0]) throw new Error("That person isn't in the team.");
  if (p.lead_owner_id === membershipId) return;
  await tx.query("UPDATE pipelines SET lead_owner_id = $3 WHERE brand_id = $1 AND id = $2", [brandId, pipelineId, membershipId]);
  await audit(tx, brandId, actor, { entity: "pipeline", entityId: pipelineId, action: "lead_owner", field: "lead_owner_id", oldValue: p.lead_owner_id, newValue: membershipId });
}
