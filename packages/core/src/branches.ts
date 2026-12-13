// Branches (centres): HQ-run centres, sublicensee centres, franchises. Added and changed by people with
// "Add and change branches" (owners always), within the package's branch limit; every change audited.
import type { Tx } from "./db";
import { audit } from "./audit";
import { can, type AccessContext } from "./access";
import { assertWithinLimit } from "./packages";
import { withPlatform, type Database } from "./db";
import type { Actor } from "./audit";
import { normalisePhone } from "./leads";

export const BRANCH_TYPES: Record<string, string> = {
  hq: "HQ", hq_managed: "HQ-run centre", partner: "Sublicensee centre", franchisee: "Franchise", branch: "Branch",
};
export const BRANCH_STATUSES: Record<string, string> = { open: "Open", coming_soon: "Coming soon", closed: "Closed", suspended: "Suspended" };
/** Statuses chosen in the edit form (suspending has its own buttons). */
export const EDITABLE_STATUSES = ["open", "coming_soon", "closed"];

export class BranchError extends Error {}

export interface BranchRow {
  id: string; name: string; type: string; status: string; suspended_by: string | null; country_code: string;
  town: string | null; state: string | null; postcode: string | null; address: string | null; contact_phone: string | null;
  owners: string[]; managers: string[]; people: number; open_leads: number;
}

export async function listBranches(tx: Tx, brandId: string): Promise<BranchRow[]> {
  return tx.query<BranchRow>(
    `SELECT u.id, u.name, u.type, u.status, u.suspended_by, u.country_code, u.town, u.state, u.postcode, u.address, u.contact_phone,
            coalesce(array_agg(DISTINCT coalesce(m.full_name, us.name)) FILTER (WHERE a.role_id = 'branch_owner'), '{}') AS owners,
            coalesce(array_agg(DISTINCT coalesce(m.full_name, us.name)) FILTER (WHERE a.role_id = 'branch_manager'), '{}') AS managers,
            count(DISTINCT a.membership_id)::int AS people,
            (SELECT count(*)::int FROM leads l WHERE l.brand_id = u.brand_id AND l.unit_id = u.id AND l.outcome = 'open') AS open_leads
       FROM units u
       LEFT JOIN role_assignments a ON a.brand_id = u.brand_id AND a.scope_type = 'unit' AND a.scope_id = u.id::text AND a.ended_at IS NULL
       LEFT JOIN memberships m ON m.id = a.membership_id AND m.active
       LEFT JOIN users us ON us.id = m.user_id
      WHERE u.brand_id = $1
      GROUP BY u.id
      ORDER BY u.type = 'hq' DESC, u.status = 'closed', u.name`, [brandId]);
}

export interface BranchInput {
  id?: string | null; name: string; type: string; status: string; countryCode: string;
  town?: string | null; state?: string | null; postcode?: string | null; address?: string | null; contactPhone?: string | null;
}

const clean = (v: string | null | undefined, max: number) => { const t = (v ?? "").trim().replace(/\s+/g, " "); return t ? t.slice(0, max) : null; };

export async function saveBranch(tx: Tx, brandId: string, input: BranchInput, actor: AccessContext): Promise<string> {
  if (!can(actor, "branches.manage")) throw new BranchError("You can't add or change branches.");
  const name = clean(input.name, 80);
  if (!name || name.length < 2) throw new BranchError("Give the branch a name.");
  if (!EDITABLE_STATUSES.includes(input.status)) throw new BranchError("Choose a status.");
  const country = (await tx.query<{ code: string; calling_code: string }>("SELECT code, calling_code FROM countries WHERE brand_id = $1 AND code = $2", [brandId, input.countryCode]))[0];
  if (!country) throw new BranchError("Choose one of the brand's countries.");
  const phone = input.contactPhone?.trim() ? normalisePhone(input.contactPhone, country.calling_code) : null;
  if (input.contactPhone?.trim() && !phone) throw new BranchError("Enter the contact number with its country code.");
  const postcode = clean(input.postcode, 12);
  if (postcode && !/^[A-Za-z0-9 -]{3,12}$/.test(postcode)) throw new BranchError("That postcode doesn't look right.");
  const fields: { name: string; status: string; country_code: string; town: string | null; state: string | null; postcode: string | null; address: string | null; contact_phone: string | null } = { name, status: input.status, country_code: country.code, town: clean(input.town, 80), state: clean(input.state, 80), postcode, address: clean(input.address, 300), contact_phone: phone };

  if (input.id) {
    const cur = (await tx.query<Record<string, unknown> & { type: string }>(
      "SELECT name, type, status, country_code, town, state, postcode, address, contact_phone FROM units WHERE brand_id = $1 AND id = $2", [brandId, input.id]))[0];
    if (!cur) throw new BranchError("Branch not found.");
    const type = cur.type === "hq" ? "hq" : input.type;                 // HQ stays HQ
    if (type !== "hq" && (!BRANCH_TYPES[type] || type === "hq")) throw new BranchError("Choose a branch type.");
    if (cur.type === "hq" && input.status === "closed") throw new BranchError("HQ can't be closed.");
    // A suspended branch stays suspended until it is resumed (by whoever may resume it).
    if (cur.status === "suspended") fields.status = "suspended";
    // Reopening a closed branch counts against the package again.
    if (cur.status === "closed" && fields.status !== "closed") await assertWithinLimit(tx, brandId, "branches");
    await tx.query(
      `UPDATE units SET name = $3, type = $4, status = $5, country_code = $6, town = $7, state = $8, postcode = $9, address = $10, contact_phone = $11
        WHERE brand_id = $1 AND id = $2`,
      [brandId, input.id, fields.name, type, fields.status, fields.country_code, fields.town, fields.state, fields.postcode, fields.address, fields.contact_phone]);
    await audit(tx, brandId, { type: "user", id: actor.userId }, { entity: "unit", entityId: input.id, action: "update", oldValue: cur, newValue: { ...fields, type } });
    return input.id;
  }
  if (!BRANCH_TYPES[input.type] || input.type === "hq") throw new BranchError("Choose a branch type.");
  if (input.status !== "closed") await assertWithinLimit(tx, brandId, "branches");
  const id = crypto.randomUUID();
  await tx.query(
    `INSERT INTO units (id, brand_id, country_code, type, name, status, town, state, postcode, address, contact_phone)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [id, brandId, fields.country_code, input.type, fields.name, fields.status, fields.town, fields.state, fields.postcode, fields.address, fields.contact_phone]);
  await audit(tx, brandId, { type: "user", id: actor.userId }, { entity: "unit", entityId: id, action: "create", newValue: { ...fields, type: input.type } });
  return id;
}

/**
 * Who may suspend, resume or delete a branch: HQ (the brand owner, a Super Admin, or the Master Admin from
 * the Platform console) for any branch, and a Branch owner for their own branches. Nobody else, even
 * with "Add and change branches".
 */
export async function branchControl(tx: Tx, actor: AccessContext, unitId: string): Promise<"hq" | "branch" | null> {
  if (actor.isOwner || actor.isSuperAdmin) return "hq";
  // Read from the roles themselves: a suspension switches the access off, not the ownership.
  const own = await tx.query("SELECT 1 FROM role_assignments WHERE brand_id = $1 AND membership_id = $2 AND role_id = 'branch_owner' AND scope_type = 'unit' AND scope_id = $3::text AND ended_at IS NULL",
    [actor.brandId, actor.membershipId, unitId]);
  return own.length ? "branch" : null;
}

async function unitFor(tx: Tx, brandId: string, unitId: string) {
  const u = (await tx.query<{ id: string; name: string; type: string; status: string; suspended_by: string | null }>(
    "SELECT id, name, type, status, suspended_by FROM units WHERE brand_id = $1 AND id = $2 FOR UPDATE", [brandId, unitId]))[0];
  if (!u) throw new BranchError("Branch not found.");
  if (u.type === "hq") throw new BranchError("HQ can't be suspended or deleted.");
  return u;
}

async function doSuspend(tx: Tx, brandId: string, unitId: string, level: "hq" | "branch", actor: Actor): Promise<void> {
  const u = await unitFor(tx, brandId, unitId);
  if (u.status === "suspended") throw new BranchError("This branch is already suspended.");
  if (u.status === "closed") throw new BranchError("This branch is closed.");
  await tx.query("UPDATE units SET status = 'suspended', suspended_by = $3, suspended_at = now() WHERE brand_id = $1 AND id = $2", [brandId, unitId, level]);
  await audit(tx, brandId, actor, { entity: "unit", entityId: unitId, action: "suspend", oldValue: { status: u.status }, newValue: { status: "suspended", by: level } });
}

async function doResume(tx: Tx, brandId: string, unitId: string, level: "hq" | "branch", actor: Actor): Promise<void> {
  const u = await unitFor(tx, brandId, unitId);
  if (u.status !== "suspended") throw new BranchError("This branch isn't suspended.");
  if (u.suspended_by === "hq" && level !== "hq") throw new BranchError("HQ suspended this branch, so only HQ can resume it.");
  await tx.query("UPDATE units SET status = 'open', suspended_by = NULL, suspended_at = NULL WHERE brand_id = $1 AND id = $2", [brandId, unitId]);
  await audit(tx, brandId, actor, { entity: "unit", entityId: unitId, action: "resume", oldValue: { status: "suspended", by: u.suspended_by }, newValue: { status: "open" } });
}

/** What stops a branch being deleted (empty means it can be). The deleting Branch owner's own role doesn't count. */
export async function branchInUse(tx: Tx, brandId: string, unitId: string, ignoreMembership?: string | null): Promise<string[]> {
  const n = (await tx.query<{ leads: number; people: number; invites: number; sources: number }>(
    `SELECT (SELECT count(*)::int FROM leads WHERE brand_id = $1 AND unit_id = $2) AS leads,
            (SELECT count(DISTINCT membership_id)::int FROM role_assignments WHERE brand_id = $1 AND scope_type = 'unit' AND scope_id = $2::text AND ended_at IS NULL
                AND membership_id IS DISTINCT FROM $3::uuid) AS people,
            (SELECT count(*)::int FROM invitations i WHERE i.brand_id = $1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL
                AND EXISTS (SELECT 1 FROM jsonb_array_elements(i.roles) r WHERE r->>'scope_id' = $2::text)) AS invites,
            (SELECT count(*)::int FROM lead_sources WHERE brand_id = $1 AND unit_id = $2) AS sources`, [brandId, unitId, ignoreMembership ?? null]))[0]!;
  const why: string[] = [];
  if (n.leads) why.push(`${n.leads} lead${n.leads === 1 ? "" : "s"}`);
  if (n.people) why.push(`${n.people} ${n.people === 1 ? "person" : "people"}`);
  if (n.invites) why.push(`${n.invites} open invitation${n.invites === 1 ? "" : "s"}`);
  if (n.sources) why.push(`${n.sources} lead source${n.sources === 1 ? "" : "s"}`);
  return why;
}

async function doDelete(tx: Tx, brandId: string, unitId: string, actor: Actor, ownMembership: string | null): Promise<void> {
  const u = await unitFor(tx, brandId, unitId);
  const why = await branchInUse(tx, brandId, unitId, ownMembership);
  if (why.length) throw new BranchError(`${u.name} has ${why.join(", ")}, so it can't be deleted. Suspend or close it instead.`);
  // The deleting Branch owner's own role there ends with it.
  if (ownMembership) await tx.query("UPDATE role_assignments SET ended_at = now() WHERE brand_id = $1 AND membership_id = $2 AND scope_type = 'unit' AND scope_id = $3::text AND ended_at IS NULL", [brandId, ownMembership, unitId]);
  await tx.query("DELETE FROM units WHERE brand_id = $1 AND id = $2", [brandId, unitId]);
  await audit(tx, brandId, actor, { entity: "unit", entityId: unitId, action: "delete", oldValue: { name: u.name, type: u.type, status: u.status } });
}

async function mustControl(tx: Tx, actor: AccessContext, unitId: string): Promise<"hq" | "branch"> {
  const level = await branchControl(tx, actor, unitId);
  if (!level) throw new BranchError("Only HQ or this branch's owner can suspend or delete it.");
  return level;
}

export async function suspendBranch(tx: Tx, brandId: string, unitId: string, actor: AccessContext): Promise<void> {
  await doSuspend(tx, brandId, unitId, await mustControl(tx, actor, unitId), { type: "user", id: actor.userId });
}
export async function resumeBranch(tx: Tx, brandId: string, unitId: string, actor: AccessContext): Promise<void> {
  await doResume(tx, brandId, unitId, await mustControl(tx, actor, unitId), { type: "user", id: actor.userId });
}
export async function deleteBranch(tx: Tx, brandId: string, unitId: string, actor: AccessContext): Promise<void> {
  const level = await mustControl(tx, actor, unitId);
  await doDelete(tx, brandId, unitId, { type: "user", id: actor.userId }, level === "branch" ? actor.membershipId : null);
}

/** The Master Admin, from the Platform console: acts as HQ, with a reason, in the private visit log. */
export async function platformBranchAction(db: Database, masterId: string, brandId: string, unitId: string, action: "suspend" | "resume" | "delete", reason: string): Promise<void> {
  await withPlatform(db, { masterId, brandId, mode: "write", reason, detail: { action: `branch_${action}`, unit_id: unitId } }, async (tx) => {
    const actor: Actor = { type: "platform", id: masterId };
    if (action === "suspend") await doSuspend(tx, brandId, unitId, "hq", actor);
    else if (action === "resume") await doResume(tx, brandId, unitId, "hq", actor);
    else await doDelete(tx, brandId, unitId, actor, null);
  });
}
