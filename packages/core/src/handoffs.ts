// Hand-offs (phase 5, decision 0010). One queue with two kinds:
//   mika   — Mika handed a chat to a person. Alerted: the lead's owner, else the people who may write to
//            leads in that pipeline/branch/country (the pipeline team), else the brand's owners.
//   branch — someone passed a lead to a branch. A clock starts (brands.handoff_minutes, default 15). Taking it
//            or replying stops the clock. If it runs out, the lead moves to the next nearest open branch
//            (same town, then same state, then the country) that hasn't had it yet, or back to HQ.
// A reply to the lead from the CRM or the phone closes open hand-offs for that lead. Every change is audited.
import type { Database, Tx } from "./db";
import { withBrand } from "./db";
import { audit, type Actor } from "./audit";
import { addNote } from "./leads";
import { can, type AccessContext } from "./access";
import { leadScope } from "./leadQueries";

export class HandoffError extends Error {}

export type HandoffKind = "mika" | "branch";

export interface HandoffRecipient { membershipId: string; name: string; email: string | null; mobile: string | null }

export interface HandoffAlert {
  brandId: string; handoffId: string; kind: HandoffKind | "returned" | "given";
  leadId: string; leadName: string; reason: string; unitName: string | null; minutes: number | null;
  conversationId: string | null; recipients: HandoffRecipient[];
}

const SEND = "(r.permissions && ARRAY['messages.send', '*'])";

/** Who is alerted about a lead's hand-off. */
export async function handoffRecipients(tx: Tx, brandId: string, leadId: string, kind: HandoffKind, unitId: string | null): Promise<HandoffRecipient[]> {
  const lead = (await tx.query<{ owner: string | null; pipeline_id: string; country_code: string; unit_id: string | null }>(
    "SELECT owner_membership_id AS owner, pipeline_id, country_code, unit_id FROM leads WHERE brand_id = $1 AND id = $2", [brandId, leadId]))[0];
  if (!lead) return [];
  const pick = (where: string, params: unknown[]) => tx.query<HandoffRecipient>(
    `SELECT DISTINCT m.id AS "membershipId", coalesce(m.full_name, u.name) AS name, u.email, m.mobile
       FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.brand_id = $1 AND m.active AND (m.ends_on IS NULL OR m.ends_on >= current_date) AND ${where}
      ORDER BY 2 LIMIT 20`, [brandId, ...params]);
  const assigned = `EXISTS (SELECT 1 FROM role_assignments a JOIN roles r ON r.id = a.role_id
      WHERE a.membership_id = m.id AND a.ended_at IS NULL AND (a.ends_on IS NULL OR a.ends_on >= current_date) AND ${SEND} AND %SCOPE%)`;
  if (kind === "branch") {
    // The branch's own people (scoped to that branch); the lead's owner too when they work there.
    const r = await pick(`m.available_for_leads AND ${assigned.replace("%SCOPE%", "a.scope_type = 'unit' AND a.scope_id = $2")}`, [unitId ?? ""]);
    if (r.length) return r;
  } else {
    if (lead.owner) {
      const o = await pick("m.id = $2 AND m.available_for_leads", [lead.owner]);
      if (o.length) return o;
    }
    const scope = `((a.scope_type = 'pipeline' AND a.scope_id = $2) OR (a.scope_type = 'unit' AND a.scope_id = $3) OR (a.scope_type = 'country' AND a.scope_id = $4))`;
    const r = await pick(`m.available_for_leads AND NOT m.is_owner AND ${assigned.replace("%SCOPE%", scope)}`, [lead.pipeline_id, lead.unit_id ?? "", lead.country_code]);
    if (r.length) return r;
  }
  return pick("m.is_owner", []);
}

async function leadInfo(tx: Tx, brandId: string, leadId: string) {
  return (await tx.query<{ name: string; phone: string | null; unit_id: string | null; country_code: string; outcome: string; owner: string | null }>(
    "SELECT coalesce(nullif(name, ''), phone, 'A lead') AS name, phone, unit_id, country_code, outcome, owner_membership_id AS owner FROM leads WHERE brand_id = $1 AND id = $2", [brandId, leadId]))[0];
}

/** Records who was alerted: they see the hand-off in their queue even when the lead isn't theirs yet. */
async function notify(tx: Tx, brandId: string, id: string, recipients: HandoffRecipient[]): Promise<HandoffRecipient[]> {
  await tx.query("UPDATE handoffs SET notify = $3::uuid[] WHERE brand_id = $1 AND id = $2", [brandId, id, recipients.map((r) => r.membershipId)]);
  return recipients;
}

/** Mika handed a chat over: opens a hand-off (one open per lead) and says who to alert. Null if one is already open. */
export async function openMikaHandoff(tx: Tx, brandId: string, leadId: string, conversationId: string | null, reason: string): Promise<HandoffAlert | null> {
  const r = await tx.query<{ id: string }>(
    `INSERT INTO handoffs (brand_id, lead_id, kind, conversation_id, reason) VALUES ($1, $2, 'mika', $3, $4)
     ON CONFLICT (brand_id, lead_id, kind) WHERE status IN ('waiting', 'taken') DO NOTHING RETURNING id`,
    [brandId, leadId, conversationId, reason.slice(0, 300)]);
  if (!r[0]) return null;
  await audit(tx, brandId, { type: "ai", id: "mika" }, { entity: "handoff", entityId: r[0].id, action: "open", newValue: { kind: "mika", lead_id: leadId, reason } });
  const lead = (await leadInfo(tx, brandId, leadId))!;
  const recipients = await notify(tx, brandId, r[0].id, await handoffRecipients(tx, brandId, leadId, "mika", null));
  return { brandId, handoffId: r[0].id, kind: "mika", leadId, leadName: lead.name, reason, unitName: null, minutes: null, conversationId, recipients };
}

export interface BranchChoice { id: string; name: string; type: string; town: string | null; state: string | null; suggested: boolean; tried: boolean }

/** Branches a lead can be passed to (open ones in its country), nearest first, with the ones it already had marked. */
export async function branchChoices(tx: Tx, brandId: string, leadId: string, nearUnitId?: string | null): Promise<BranchChoice[]> {
  const lead = await leadInfo(tx, brandId, leadId);
  if (!lead) return [];
  const near = (await tx.query<{ town: string | null; state: string | null }>("SELECT town, state FROM units WHERE id = $1", [nearUnitId ?? lead.unit_id ?? "00000000-0000-0000-0000-000000000000"]))[0];
  const rows = await tx.query<BranchChoice & { rank: number }>(
    `SELECT u.id, u.name, u.type, u.town, u.state,
            EXISTS (SELECT 1 FROM handoffs h WHERE h.brand_id = $1 AND h.lead_id = $2 AND h.kind = 'branch' AND h.unit_id = u.id) AS tried,
            CASE WHEN $4::text IS NOT NULL AND lower(u.town) = lower($4) THEN 0 WHEN $5::text IS NOT NULL AND lower(u.state) = lower($5) THEN 1 ELSE 2 END AS rank
       FROM units u WHERE u.brand_id = $1 AND u.country_code = $3 AND u.status = 'open' AND u.type <> 'hq' AND u.id IS DISTINCT FROM $6::uuid AND u.id IS DISTINCT FROM $7::uuid
      ORDER BY rank, u.name`, [brandId, leadId, lead.country_code, near?.town ?? null, near?.state ?? null, lead.unit_id, nearUnitId ?? null]);
  const firstFree = rows.find((r) => !r.tried);
  return rows.map(({ rank: _r, ...b }) => ({ ...b, suggested: !!firstFree && b.id === firstFree.id }));
}

async function brandMinutes(tx: Tx, brandId: string): Promise<number> {
  return (await tx.query<{ m: number }>("SELECT handoff_minutes AS m FROM brands WHERE id = $1", [brandId]))[0]?.m ?? 15;
}

/** The least-busy person who may write to leads at a branch, to own the lead there (null if nobody). */
async function branchOwner(tx: Tx, brandId: string, unitId: string): Promise<string | null> {
  return (await tx.query<{ id: string }>(
    `SELECT m.id FROM memberships m
      WHERE m.brand_id = $1 AND m.active AND m.available_for_leads AND (m.ends_on IS NULL OR m.ends_on >= current_date)
        AND EXISTS (SELECT 1 FROM role_assignments a JOIN roles r ON r.id = a.role_id WHERE a.membership_id = m.id AND a.ended_at IS NULL
                    AND (a.ends_on IS NULL OR a.ends_on >= current_date) AND ${SEND} AND a.scope_type = 'unit' AND a.scope_id = $2)
      ORDER BY (SELECT count(*) FROM leads l WHERE l.brand_id = $1 AND l.owner_membership_id = m.id AND l.outcome = 'open'), m.created_at LIMIT 1`,
    [brandId, unitId]))[0]?.id ?? null;
}

async function startBranchHandoff(tx: Tx, brandId: string, leadId: string, unitId: string, opts: { fromUnit: string | null; by: string | null; reason: string; attempt: number; actor: Actor }): Promise<HandoffAlert> {
  const minutes = await brandMinutes(tx, brandId);
  const owner = await branchOwner(tx, brandId, unitId);
  await tx.query("UPDATE leads SET unit_id = $3, owner_membership_id = coalesce($4, owner_membership_id), updated_at = now(), last_activity_at = now() WHERE brand_id = $1 AND id = $2",
    [brandId, leadId, unitId, owner]);
  const id = (await tx.query<{ id: string }>(
    `INSERT INTO handoffs (brand_id, lead_id, kind, unit_id, from_unit_id, handed_by, reason, attempt, due_at)
     VALUES ($1, $2, 'branch', $3, $4, $5, $6, $7, now() + make_interval(mins => $8)) RETURNING id`,
    [brandId, leadId, unitId, opts.fromUnit, opts.by, opts.reason.slice(0, 300), opts.attempt, minutes]))[0]!.id;
  const unit = (await tx.query<{ name: string }>("SELECT name FROM units WHERE id = $1", [unitId]))[0]!;
  await addNote(tx, brandId, leadId, `Handed to ${unit.name}${opts.reason ? `: ${opts.reason}` : ""}. They have ${minutes} minutes to take it.`, opts.actor, true);
  await audit(tx, brandId, opts.actor, { entity: "handoff", entityId: id, action: "open", newValue: { kind: "branch", lead_id: leadId, unit_id: unitId, attempt: opts.attempt, minutes } });
  const lead = (await leadInfo(tx, brandId, leadId))!;
  return { brandId, handoffId: id, kind: "branch", leadId, leadName: lead.name, reason: opts.reason, unitName: unit.name, minutes,
    conversationId: (await tx.query<{ id: string }>("SELECT id FROM conversations WHERE brand_id = $1 AND lead_id = $2 ORDER BY last_message_at DESC NULLS LAST LIMIT 1", [brandId, leadId]))[0]?.id ?? null,
    recipients: await notify(tx, brandId, id, await handoffRecipients(tx, brandId, leadId, "branch", unitId)) };
}

/** "Hand to branch": people allowed to give leads to someone else. Starts the branch clock. */
export async function handToBranch(tx: Tx, access: AccessContext, allCountries: string[], leadId: string, unitId: string, reason: string): Promise<HandoffAlert> {
  const scope = leadScope(access, allCountries, 3);
  const lead = (await tx.query<{ country_code: string; pipeline_id: string; unit_id: string | null; outcome: string }>(
    `SELECT l.country_code, l.pipeline_id, l.unit_id, l.outcome FROM leads l WHERE l.brand_id = $1 AND l.id = $2 AND ${scope.sql}`, [access.brandId, leadId, ...scope.params]))[0];
  if (!lead) throw new HandoffError("Lead not found.");
  if (!can(access, "leads.reassign", { country: lead.country_code, pipeline: lead.pipeline_id, unit: lead.unit_id ?? undefined })) throw new HandoffError("You can't pass leads to branches.");
  if (lead.outcome !== "open") throw new HandoffError("This lead is closed.");
  const unit = (await tx.query<{ country_code: string; status: string; type: string }>("SELECT country_code, status, type FROM units WHERE brand_id = $1 AND id = $2", [access.brandId, unitId]))[0];
  if (!unit || unit.type === "hq") throw new HandoffError("Choose a branch.");
  if (unit.status !== "open") throw new HandoffError("That branch isn't open.");
  if (unit.country_code !== lead.country_code) throw new HandoffError("That branch is in another country.");
  if (unitId === lead.unit_id) throw new HandoffError("The lead is already with that branch.");
  // A newer hand-off replaces an open one.
  await tx.query("UPDATE handoffs SET status = 'cancelled', closed_at = now(), closed_by = $3 WHERE brand_id = $1 AND lead_id = $2 AND kind = 'branch' AND status IN ('waiting', 'taken')",
    [access.brandId, leadId, access.membershipId]);
  return startBranchHandoff(tx, access.brandId, leadId, unitId, { fromUnit: lead.unit_id, by: access.membershipId, reason: reason.trim(), attempt: 1, actor: { type: "user", id: access.userId } });
}

async function openHandoffFor(tx: Tx, access: AccessContext, allCountries: string[], id: string) {
  const scope = leadScope(access, allCountries, 3);
  const h = (await tx.query<{ id: string; kind: HandoffKind; status: string; lead_id: string; unit_id: string | null; country_code: string; pipeline_id: string }>(
    `SELECT h.id, h.kind, h.status, h.lead_id, h.unit_id, l.country_code, l.pipeline_id FROM handoffs h JOIN leads l ON l.id = h.lead_id
      WHERE h.brand_id = $1 AND h.id = $2 AND (${scope.sql} OR $${3 + scope.params.length} = ANY(h.notify))`, [access.brandId, id, ...scope.params, access.membershipId]))[0];
  if (!h) throw new HandoffError("Hand-off not found.");
  if (!can(access, "messages.send", { country: h.country_code, pipeline: h.pipeline_id, unit: h.unit_id ?? undefined })) throw new HandoffError("You can't take this lead.");
  return h;
}

/** "Take it": the person will handle this lead now. A branch hand-off's clock stops and the lead becomes theirs. */
export async function takeHandoff(tx: Tx, access: AccessContext, allCountries: string[], id: string): Promise<void> {
  const h = await openHandoffFor(tx, access, allCountries, id);
  if (h.status !== "waiting") throw new HandoffError(h.status === "taken" ? "Someone has already taken it." : "This hand-off is closed.");
  await tx.query("UPDATE handoffs SET status = 'taken', taken_by = $3, taken_at = now() WHERE brand_id = $1 AND id = $2", [access.brandId, id, access.membershipId]);
  await tx.query("UPDATE leads SET owner_membership_id = $3, updated_at = now() WHERE brand_id = $1 AND id = $2", [access.brandId, h.lead_id, access.membershipId]);
  await audit(tx, access.brandId, { type: "user", id: access.userId }, { entity: "handoff", entityId: id, action: "take", newValue: { lead_id: h.lead_id } });
}

/** "Done": the person has dealt with it. */
export async function closeHandoff(tx: Tx, access: AccessContext, allCountries: string[], id: string): Promise<void> {
  const h = await openHandoffFor(tx, access, allCountries, id);
  if (h.status !== "waiting" && h.status !== "taken") throw new HandoffError("This hand-off is already closed.");
  await tx.query("UPDATE handoffs SET status = 'done', closed_at = now(), closed_by = $3, taken_by = coalesce(taken_by, $3), taken_at = coalesce(taken_at, now()) WHERE brand_id = $1 AND id = $2",
    [access.brandId, id, access.membershipId]);
  if (h.kind === "mika") await tx.query("UPDATE conversations SET mika_handoff_at = NULL WHERE brand_id = $1 AND lead_id = $2", [access.brandId, h.lead_id]);
  await audit(tx, access.brandId, { type: "user", id: access.userId }, { entity: "handoff", entityId: id, action: "done", newValue: { lead_id: h.lead_id } });
}

/** A person replied to the lead (CRM or phone): open hand-offs for that lead are done. */
export async function closeHandoffsOnReply(tx: Tx, brandId: string, leadId: string | null, membershipId: string | null): Promise<void> {
  if (!leadId) return;
  const closed = await tx.query<{ id: string }>(
    `UPDATE handoffs SET status = 'done', closed_at = now(), closed_by = $3, taken_by = coalesce(taken_by, $3), taken_at = coalesce(taken_at, now())
      WHERE brand_id = $1 AND lead_id = $2 AND status IN ('waiting', 'taken') RETURNING id`, [brandId, leadId, membershipId]);
  for (const c of closed) await audit(tx, brandId, { type: "system", id: "reply" }, { entity: "handoff", entityId: c.id, action: "done_by_reply", newValue: { lead_id: leadId, membership_id: membershipId } });
}

/**
 * The timer: a branch hand-off whose clock ran out moves to the next nearest branch that hasn't had it,
 * or back to HQ. Returns who to alert (the next branch, or HQ and the person who handed it).
 */
export async function expireHandoff(db: Database, brandId: string, id: string): Promise<HandoffAlert | null> {
  return withBrand(db, { brandId }, async (tx) => {
    const h = (await tx.query<{ lead_id: string; unit_id: string; handed_by: string | null; attempt: number; reason: string; status: string; due_at: string }>(
      "SELECT lead_id, unit_id, handed_by, attempt, reason, status, due_at FROM handoffs WHERE brand_id = $1 AND id = $2 FOR UPDATE", [brandId, id]))[0];
    if (!h || h.status !== "waiting" || new Date(h.due_at) > new Date()) return null;
    const actor: Actor = { type: "system", id: "handoff-timer" };
    const unit = (await tx.query<{ name: string }>("SELECT name FROM units WHERE id = $1", [h.unit_id]))[0]!;
    await tx.query("UPDATE handoffs SET status = 'expired', closed_at = now() WHERE brand_id = $1 AND id = $2", [brandId, id]);
    await audit(tx, brandId, actor, { entity: "handoff", entityId: id, action: "expire", newValue: { lead_id: h.lead_id, unit_id: h.unit_id } });
    const lead = (await leadInfo(tx, brandId, h.lead_id))!;
    if (lead.outcome !== "open") return null;
    const next = (await branchChoices(tx, brandId, h.lead_id, h.unit_id)).find((b) => b.suggested);
    if (next && h.attempt < 50) {
      return startBranchHandoff(tx, brandId, h.lead_id, next.id, {
        fromUnit: h.unit_id, by: h.handed_by, reason: `${unit.name} didn't take it in time`, attempt: h.attempt + 1, actor });
    }
    // No branch left: back to HQ, to the person who handed it (else HQ's people).
    const hq = (await tx.query<{ id: string }>("SELECT id FROM units WHERE brand_id = $1 AND country_code = $2 AND type = 'hq'", [brandId, lead.country_code]))[0];
    await tx.query("UPDATE leads SET unit_id = $3, owner_membership_id = coalesce($4, owner_membership_id), updated_at = now() WHERE brand_id = $1 AND id = $2",
      [brandId, h.lead_id, hq?.id ?? null, h.handed_by]);
    await addNote(tx, brandId, h.lead_id, `${unit.name} didn't take it in time and no other branch is left, so the lead is back with HQ.`, actor);
    const recipients = h.handed_by
      ? await tx.query<HandoffRecipient>(`SELECT m.id AS "membershipId", coalesce(m.full_name, u.name) AS name, u.email, m.mobile FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.id = $1 AND m.active`, [h.handed_by])
      : await handoffRecipients(tx, brandId, h.lead_id, "mika", null);
    return { brandId, handoffId: id, kind: "returned", leadId: h.lead_id, leadName: lead.name, reason: `${unit.name} didn't take it in time`, unitName: "HQ", minutes: null, conversationId: null, recipients };
  });
}

export async function dueHandoffs(db: Database, at = new Date()): Promise<{ brand_id: string; id: string }[]> {
  return withBrand(db, {}, (tx) => tx.query("SELECT * FROM handoffs_due($1)", [at.toISOString()]));
}

export interface HandoffRow {
  id: string; kind: HandoffKind; status: string; reason: string; created_at: string; due_at: string | null; attempt: number;
  lead_id: string; lead_name: string; pipeline: string; unit_name: string | null; taken_by_name: string | null; conversation_id: string | null; closed_at: string | null;
  /** Who it waits for: the people alerted (e.g. the person it was given to). */
  for_names: string[];
}

/** The queue for a person: hand-offs on leads they can see. open = waiting or taken; else the last 7 days of closed ones. */
export async function listHandoffs(tx: Tx, access: AccessContext, allCountries: string[], which: "open" | "closed"): Promise<HandoffRow[]> {
  const scope = leadScope(access, allCountries, 2);
  return tx.query<HandoffRow>(
    `SELECT h.id, h.kind, h.status, h.reason, h.created_at, h.due_at, h.attempt, h.closed_at, h.lead_id,
            coalesce(nullif(l.name, ''), l.phone, 'A lead') AS lead_name, p.name AS pipeline, u.name AS unit_name,
            coalesce(tm.full_name, tu.name) AS taken_by_name,
            coalesce((SELECT array_agg(coalesce(nm.full_name, nu.name) ORDER BY 1) FROM memberships nm JOIN users nu ON nu.id = nm.user_id WHERE nm.id = ANY(h.notify)), '{}') AS for_names,
            coalesce(h.conversation_id, (SELECT c.id FROM conversations c WHERE c.brand_id = h.brand_id AND c.lead_id = h.lead_id ORDER BY c.last_message_at DESC NULLS LAST LIMIT 1)) AS conversation_id
       FROM handoffs h JOIN leads l ON l.id = h.lead_id JOIN pipelines p ON p.id = l.pipeline_id
       LEFT JOIN units u ON u.id = h.unit_id
       LEFT JOIN memberships tm ON tm.id = h.taken_by LEFT JOIN users tu ON tu.id = tm.user_id
      WHERE h.brand_id = $1 AND (${scope.sql} OR $${2 + scope.params.length} = ANY(h.notify))
        AND ${which === "open" ? "h.status IN ('waiting', 'taken')" : "h.status IN ('done', 'expired', 'cancelled') AND h.closed_at > now() - interval '7 days'"}
      ORDER BY ${which === "open" ? "h.status = 'taken', h.created_at" : "h.closed_at DESC"} LIMIT 200`, [access.brandId, ...scope.params, access.membershipId]);
}

/** For the menu badge: hand-offs waiting for someone, on leads this person can see. */
export async function waitingHandoffCount(tx: Tx, access: AccessContext, allCountries: string[]): Promise<number> {
  const scope = leadScope(access, allCountries, 2);
  return (await tx.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM handoffs h JOIN leads l ON l.id = h.lead_id WHERE h.brand_id = $1 AND h.status = 'waiting' AND (${scope.sql} OR $${2 + scope.params.length} = ANY(h.notify))`,
    [access.brandId, ...scope.params, access.membershipId]))[0]!.n;
}

export interface HandoffSettings { minutes: number; email: boolean; whatsapp: boolean }

export async function getHandoffSettings(tx: Tx, brandId: string): Promise<HandoffSettings> {
  const r = (await tx.query<HandoffSettings>("SELECT handoff_minutes AS minutes, handoff_email AS email, handoff_whatsapp AS whatsapp FROM brands WHERE id = $1", [brandId]))[0];
  return r ?? { minutes: 15, email: true, whatsapp: true };
}

export async function saveHandoffSettings(tx: Tx, access: AccessContext, s: HandoffSettings): Promise<void> {
  if (!can(access, "settings.manage")) throw new HandoffError("You can't change brand settings.");
  if (!Number.isInteger(s.minutes) || s.minutes < 1 || s.minutes > 1440) throw new HandoffError("Choose between 1 minute and 24 hours.");
  const old = await getHandoffSettings(tx, access.brandId);
  await tx.query("UPDATE brands SET handoff_minutes = $2, handoff_email = $3, handoff_whatsapp = $4 WHERE id = $1", [access.brandId, s.minutes, !!s.email, !!s.whatsapp]);
  await audit(tx, access.brandId, { type: "user", id: access.userId }, { entity: "brand", entityId: access.brandId, action: "handoff_settings", oldValue: old, newValue: s });
}

export interface GiveChoice {
  membershipId: string; name: string;
  /** Null when they can work the lead where it is; otherwise the pipeline the lead moves to so they can. */
  moveTo: { id: string; name: string } | null;
}

/** Grants that let someone write to leads (messages.send), as scope rows. */
async function sendScopes(tx: Tx, brandId: string) {
  return tx.query<{ membership_id: string; scope_type: string; scope_id: string | null }>(
    `SELECT a.membership_id, a.scope_type, a.scope_id FROM role_assignments a JOIN roles r ON r.id = a.role_id
      WHERE a.brand_id = $1 AND a.ended_at IS NULL AND (a.ends_on IS NULL OR a.ends_on >= current_date) AND ${SEND}`, [brandId]);
}

/** People a lead can be given to: those who can work it where it is, and those who can after it moves to their pipeline. */
export async function giveChoices(tx: Tx, access: AccessContext, allCountries: string[], leadId: string): Promise<GiveChoice[]> {
  const scope = leadScope(access, allCountries, 3);
  const lead = (await tx.query<{ pipeline_id: string; country_code: string; unit_id: string | null; owner: string | null }>(
    `SELECT l.pipeline_id, l.country_code, l.unit_id, l.owner_membership_id AS owner FROM leads l WHERE l.brand_id = $1 AND l.id = $2 AND ${scope.sql}`,
    [access.brandId, leadId, ...scope.params]))[0];
  if (!lead) return [];
  const people = await tx.query<{ id: string; name: string; is_owner: boolean }>(
    `SELECT m.id, coalesce(m.full_name, u.name) AS name, m.is_owner FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.brand_id = $1 AND m.active AND m.available_for_leads AND (m.ends_on IS NULL OR m.ends_on >= current_date) ORDER BY 2`, [access.brandId]);
  const scopes = await sendScopes(tx, access.brandId);
  const pipelines = new Map((await tx.query<{ id: string; name: string }>("SELECT id, name FROM pipelines WHERE brand_id = $1 AND active ORDER BY position", [access.brandId])).map((p) => [p.id, p.name]));
  const out: GiveChoice[] = [];
  for (const p of people) {
    if (p.id === lead.owner) continue;
    const mine = scopes.filter((x) => x.membership_id === p.id);
    const fits = p.is_owner || mine.some((x) => x.scope_type === "brand" || (x.scope_type === "country" && x.scope_id === lead.country_code)
      || (x.scope_type === "pipeline" && x.scope_id === lead.pipeline_id) || (x.scope_type === "unit" && x.scope_id === lead.unit_id));
    if (fits) { out.push({ membershipId: p.id, name: p.name, moveTo: null }); continue; }
    for (const x of mine) {
      if (x.scope_type === "pipeline" && x.scope_id && pipelines.has(x.scope_id)) out.push({ membershipId: p.id, name: p.name, moveTo: { id: x.scope_id, name: pipelines.get(x.scope_id)! } });
    }
  }
  return out;
}

/**
 * "Give to someone": the lead becomes theirs (moving it to their pipeline first when needed). An open hand-off
 * on the lead now waits for them; they are alerted. Needs "Give leads to someone else".
 */
export async function giveLead(tx: Tx, access: AccessContext, allCountries: string[], leadId: string, membershipId: string, moveToPipelineId: string | null, note: string): Promise<HandoffAlert> {
  const scope = leadScope(access, allCountries, 3);
  const lead = (await tx.query<{ pipeline_id: string; country_code: string; unit_id: string | null; outcome: string; stage_key: string }>(
    `SELECT l.pipeline_id, l.country_code, l.unit_id, l.outcome, s.key AS stage_key FROM leads l JOIN stages s ON s.id = l.stage_id
      WHERE l.brand_id = $1 AND l.id = $2 AND ${scope.sql}`, [access.brandId, leadId, ...scope.params]))[0];
  if (!lead) throw new HandoffError("Lead not found.");
  if (!can(access, "leads.reassign", { country: lead.country_code, pipeline: lead.pipeline_id, unit: lead.unit_id ?? undefined })) throw new HandoffError("You can't give leads to someone else.");
  const choice = (await giveChoices(tx, access, allCountries, leadId)).find((c) => c.membershipId === membershipId && (c.moveTo?.id ?? null) === (moveToPipelineId || null));
  if (!choice) throw new HandoffError("That person can't take this lead.");
  const actor: Actor = { type: "user", id: access.userId };
  if (choice.moveTo) {
    // Same stage by key if the new pipeline has it, else its first open stage.
    const stage = (await tx.query<{ id: string }>(
      `SELECT id FROM stages WHERE brand_id = $1 AND pipeline_id = $2 ORDER BY (key = $3) DESC, (outcome = 'open') DESC, position LIMIT 1`,
      [access.brandId, choice.moveTo.id, lead.stage_key]))[0];
    if (!stage) throw new HandoffError("That pipeline has no stages.");
    const from = (await tx.query<{ name: string }>("SELECT name FROM pipelines WHERE id = $1", [lead.pipeline_id]))[0]!.name;
    await tx.query("UPDATE leads SET pipeline_id = $3, stage_id = $4, updated_at = now() WHERE brand_id = $1 AND id = $2", [access.brandId, leadId, choice.moveTo.id, stage.id]);
    await addNote(tx, access.brandId, leadId, `Moved from ${from} to ${choice.moveTo.name}.`, actor, true);
    await audit(tx, access.brandId, actor, { entity: "lead", entityId: leadId, action: "move_pipeline", field: "pipeline_id", oldValue: lead.pipeline_id, newValue: choice.moveTo.id });
  }
  const before = (await tx.query<{ o: string | null }>("SELECT owner_membership_id AS o FROM leads WHERE id = $1", [leadId]))[0]?.o ?? null;
  await tx.query("UPDATE leads SET owner_membership_id = $3, updated_at = now(), last_activity_at = now() WHERE brand_id = $1 AND id = $2", [access.brandId, leadId, membershipId]);
  const me = (await tx.query<{ name: string }>("SELECT coalesce(m.full_name, u.name) AS name FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.id = $1", [access.membershipId]))[0]?.name ?? "Someone";
  await addNote(tx, access.brandId, leadId, `${me} gave this lead to ${choice.name}${note.trim() ? `: ${note.trim()}` : ""}.`, actor, true);
  await audit(tx, access.brandId, actor, { entity: "lead", entityId: leadId, action: "give", field: "owner_membership_id", oldValue: before, newValue: membershipId });
  // An open hand-off now waits for them; otherwise one is opened so it shows in their queue.
  const open = (await tx.query<{ id: string }>(
    `UPDATE handoffs SET status = 'waiting', taken_by = NULL, taken_at = NULL, notify = ARRAY[$3::uuid], reason = left($4, 300)
      WHERE brand_id = $1 AND lead_id = $2 AND status IN ('waiting', 'taken') RETURNING id`,
    [access.brandId, leadId, membershipId, `Given by ${me} to ${choice.name}${note.trim() ? `: ${note.trim()}` : ""}`]))[0];
  const id = open?.id ?? (await tx.query<{ id: string }>(
    `INSERT INTO handoffs (brand_id, lead_id, kind, handed_by, reason, notify) VALUES ($1, $2, 'mika', $3, left($4, 300), ARRAY[$5::uuid]) RETURNING id`,
    [access.brandId, leadId, access.membershipId, `Given by ${me} to ${choice.name}${note.trim() ? `: ${note.trim()}` : ""}`, membershipId]))[0]!.id;
  await audit(tx, access.brandId, actor, { entity: "handoff", entityId: id, action: "give", newValue: { to: membershipId } });
  const info = (await leadInfo(tx, access.brandId, leadId))!;
  const to = await tx.query<HandoffRecipient>(`SELECT m.id AS "membershipId", coalesce(m.full_name, u.name) AS name, u.email, m.mobile FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.id = $1`, [membershipId]);
  return { brandId: access.brandId, handoffId: id, kind: "given", leadId, leadName: info.name, reason: note.trim() ? `${me}: ${note.trim()}` : `from ${me}`, unitName: null, minutes: null,
    conversationId: (await tx.query<{ id: string }>("SELECT id FROM conversations WHERE brand_id = $1 AND lead_id = $2 ORDER BY last_message_at DESC NULLS LAST LIMIT 1", [access.brandId, leadId]))[0]?.id ?? null,
    recipients: to };
}
