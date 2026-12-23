// Reading leads for the screens. Who sees what is decided here, once:
//  - brand owners and Super Admins: every lead;
//  - leads.view_all: every lead in their countries;
//  - leads.view_pipeline: scoped to a pipeline, its leads (their countries); to a country, that country's leads;
//    to a branch, that branch's leads; brand-wide, every lead in their countries;
//  - leads.view_unit (scoped to a branch): that branch's leads;
//  - everyone else with a role: the leads they own.
// The brand wall in the database still applies underneath all of this.
import type { Tx } from "./db";
import type { AccessContext } from "./access";
import { visibleCountries } from "./access";

export interface LeadRow {
  id: string; name: string; phone: string | null; email: string | null; whatsapp_username: string | null; country_code: string;
  pipeline_key: string; stage_key: string; stage_name: string; outcome: string;
  owner_name: string | null; source_name: string | null; last_activity_at: string; created_at: string;
  /** No reply to Mika's first contact and two reminders (decision 0013). */
  kiv_at: string | null;
  owner_membership_id: string | null; pipeline_name: string;
}

export interface LeadFilter { pipelineKey?: string; stageKey?: string; mine?: boolean; kiv?: boolean; search?: string; outcome?: "open" | "won" | "lost" | "all" | "recent"; limit?: number }

/** SQL condition (on alias l) and params limiting leads to what this person may see. */
export function leadScope(access: AccessContext, allCountries: string[], firstParam: number): { sql: string; params: unknown[] } {
  if (access.isOwner || access.isSuperAdmin) return { sql: "TRUE", params: [] };
  const countries = visibleCountries(access, allCountries);
  const parts: string[] = [];
  const params: unknown[] = [];
  const p = (v: unknown) => { params.push(v); return `$${firstParam + params.length - 1}`; };
  const has = (perm: string, g: AccessContext["grants"][number]) => g.permissions.includes(perm) || g.permissions.includes("*");

  if (access.grants.some((g) => has("leads.view_all", g) && g.scope.type !== "unit")) {
    parts.push(`l.country_code = ANY(${p(countries)}::text[])`);
  }
  const pipelineIds = access.grants.filter((g) => has("leads.view_pipeline", g) && g.scope.type === "pipeline").map((g) => (g.scope as { id: string }).id);
  if (access.grants.some((g) => has("leads.view_pipeline", g) && g.scope.type === "brand")) parts.push(`l.country_code = ANY(${p(countries)}::text[])`);
  if (pipelineIds.length) parts.push(`(l.pipeline_id = ANY(${p(pipelineIds)}::uuid[]) AND l.country_code = ANY(${p(countries)}::text[]))`);
  // Pipeline visibility given at country or branch level covers that country's or branch's leads.
  const pipeCountries = access.grants.filter((g) => has("leads.view_pipeline", g) && g.scope.type === "country").map((g) => (g.scope as { id: string }).id).filter((c) => countries.includes(c));
  if (pipeCountries.length) parts.push(`l.country_code = ANY(${p(pipeCountries)}::text[])`);
  const pipeUnits = access.grants.filter((g) => has("leads.view_pipeline", g) && g.scope.type === "unit").map((g) => (g.scope as { id: string }).id);
  if (pipeUnits.length) parts.push(`l.unit_id = ANY(${p(pipeUnits)}::uuid[])`);
  const unitIds = access.grants.filter((g) => (has("leads.view_unit", g) || has("leads.view_all", g)) && g.scope.type === "unit").map((g) => (g.scope as { id: string }).id);
  if (unitIds.length) parts.push(`l.unit_id = ANY(${p(unitIds)}::uuid[])`);
  parts.push(`l.owner_membership_id = ${p(access.membershipId)}`);
  return { sql: `(${parts.join(" OR ")})`, params };
}

export async function listLeads(tx: Tx, access: AccessContext, allCountries: string[], f: LeadFilter = {}): Promise<LeadRow[]> {
  const params: unknown[] = [access.brandId];
  const where = ["l.brand_id = $1"];
  const add = (cond: (n: string) => string, v: unknown) => { params.push(v); where.push(cond(`$${params.length}`)); };
  if (f.pipelineKey) add((n) => `p.key = ${n}`, f.pipelineKey);
  if (f.stageKey) add((n) => `s.key = ${n}`, f.stageKey);
  if (f.mine) add((n) => `l.owner_membership_id = ${n}`, access.membershipId);
  if (f.kiv) where.push("l.kiv_at IS NOT NULL");
  // "recent": open leads, plus those won or lost in the last 30 days.
  if (f.outcome === "recent") where.push("(l.outcome = 'open' OR l.updated_at > now() - interval '30 days')");
  else if (f.outcome && f.outcome !== "all") add((n) => `l.outcome = ${n}`, f.outcome);
  else if (!f.outcome) where.push("l.outcome = 'open'");
  if (f.search?.trim()) {
    const q = f.search.trim();
    const digits = q.replace(/\D/g, "");
    params.push(`%${q.toLowerCase()}%`);
    const like = `$${params.length}`;
    let cond = `(lower(l.name) LIKE ${like} OR l.email LIKE ${like}`;
    if (digits.length >= 4) { params.push(`%${digits.replace(/^0/, "")}%`); cond += ` OR l.phone LIKE $${params.length}`; }
    where.push(cond + ")");
  }
  const scope = leadScope(access, allCountries, params.length + 1);
  params.push(...scope.params);
  where.push(scope.sql);
  params.push(Math.min(Math.max(f.limit ?? 200, 1), 2000));
  return tx.query<LeadRow>(
    `SELECT l.id, l.name, l.phone, l.email, l.whatsapp_username, l.country_code, p.key AS pipeline_key, s.key AS stage_key, s.name AS stage_name, l.outcome,
            coalesce(m.full_name, u.name) AS owner_name, src.name AS source_name, l.last_activity_at, l.created_at, l.kiv_at,
            l.owner_membership_id, p.name AS pipeline_name
       FROM leads l
       JOIN pipelines p ON p.id = l.pipeline_id
       JOIN stages s ON s.id = l.stage_id
       LEFT JOIN memberships m ON m.id = l.owner_membership_id
       LEFT JOIN users u ON u.id = m.user_id
       LEFT JOIN lead_sources src ON src.id = l.source_id
      WHERE ${where.join(" AND ")}
      ORDER BY l.last_activity_at DESC
      LIMIT $${params.length}`, params);
}

export interface LeadDetail extends LeadRow {
  pipeline_id: string; fields: Record<string, unknown>; whatsapp_user_id: string | null; unit_id: string | null;
  stages: { key: string; name: string; outcome: string; required_fields: string[] }[];
  field_defs: { key: string; label: string; type: string; sensitive: boolean }[];
  events: { kind: string; actor_type: string; actor_name: string | null; data: Record<string, unknown>; at: string }[];
}

/** One lead, if this person may see it; sensitive fields are left out unless they may see prices. */
export async function getLead(tx: Tx, access: AccessContext, allCountries: string[], leadId: string, canSeePrices: boolean): Promise<LeadDetail | null> {
  const scope = leadScope(access, allCountries, 3);
  const row = (await tx.query<LeadDetail>(
    `SELECT l.id, l.name, l.phone, l.email, l.whatsapp_user_id, l.whatsapp_username, l.country_code, l.fields, l.owner_membership_id, l.outcome, l.last_activity_at, l.created_at, l.unit_id,
            p.id AS pipeline_id, p.key AS pipeline_key, p.name AS pipeline_name, s.key AS stage_key, s.name AS stage_name,
            coalesce(m.full_name, u.name) AS owner_name, src.name AS source_name
       FROM leads l JOIN pipelines p ON p.id = l.pipeline_id JOIN stages s ON s.id = l.stage_id
       LEFT JOIN memberships m ON m.id = l.owner_membership_id LEFT JOIN users u ON u.id = m.user_id
       LEFT JOIN lead_sources src ON src.id = l.source_id
      WHERE l.brand_id = $1 AND l.id = $2 AND ${scope.sql}`, [access.brandId, leadId, ...scope.params]))[0];
  if (!row) return null;
  row.stages = await tx.query("SELECT key, name, outcome, required_fields FROM stages WHERE pipeline_id = $1 ORDER BY position", [row.pipeline_id]);
  row.field_defs = await tx.query("SELECT key, label, type, sensitive FROM pipeline_fields WHERE pipeline_id = $1 ORDER BY position", [row.pipeline_id]);
  if (!canSeePrices) {
    for (const d of row.field_defs) if (d.sensitive) delete row.fields[d.key];
    row.field_defs = row.field_defs.filter((d) => !d.sensitive);
  }
  row.events = await tx.query(
    `SELECT e.kind, e.actor_type, u.name AS actor_name, e.data, e.at FROM lead_events e
       LEFT JOIN users u ON e.actor_type = 'user' AND u.id::text = e.actor_id
      WHERE e.brand_id = $1 AND e.lead_id = $2 ORDER BY e.id DESC LIMIT 200`, [access.brandId, leadId]);
  return row;
}
