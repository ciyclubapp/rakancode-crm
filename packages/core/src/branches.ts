// Branches (centres): HQ-run centres, sublicensee centres, franchises. Added and changed by people with
// "Add and change branches" (owners always), within the package's branch limit; every change audited.
import type { Tx } from "./db";
import { audit } from "./audit";
import { can, type AccessContext } from "./access";
import { assertWithinLimit } from "./packages";
import { normalisePhone } from "./leads";

export const BRANCH_TYPES: Record<string, string> = {
  hq: "HQ", hq_managed: "HQ-run centre", partner: "Sublicensee centre", franchisee: "Franchise", branch: "Branch",
};
export const BRANCH_STATUSES: Record<string, string> = { open: "Open", coming_soon: "Coming soon", closed: "Closed" };

export class BranchError extends Error {}

export interface BranchRow {
  id: string; name: string; type: string; status: string; country_code: string;
  town: string | null; state: string | null; postcode: string | null; address: string | null; contact_phone: string | null;
  owners: string[]; managers: string[]; people: number; open_leads: number;
}

export async function listBranches(tx: Tx, brandId: string): Promise<BranchRow[]> {
  return tx.query<BranchRow>(
    `SELECT u.id, u.name, u.type, u.status, u.country_code, u.town, u.state, u.postcode, u.address, u.contact_phone,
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
  if (!BRANCH_STATUSES[input.status]) throw new BranchError("Choose a status.");
  const country = (await tx.query<{ code: string; calling_code: string }>("SELECT code, calling_code FROM countries WHERE brand_id = $1 AND code = $2", [brandId, input.countryCode]))[0];
  if (!country) throw new BranchError("Choose one of the brand's countries.");
  const phone = input.contactPhone?.trim() ? normalisePhone(input.contactPhone, country.calling_code) : null;
  if (input.contactPhone?.trim() && !phone) throw new BranchError("Enter the contact number with its country code.");
  const postcode = clean(input.postcode, 12);
  if (postcode && !/^[A-Za-z0-9 -]{3,12}$/.test(postcode)) throw new BranchError("That postcode doesn't look right.");
  const fields = { name, status: input.status, country_code: country.code, town: clean(input.town, 80), state: clean(input.state, 80), postcode, address: clean(input.address, 300), contact_phone: phone };

  if (input.id) {
    const cur = (await tx.query<Record<string, unknown> & { type: string }>(
      "SELECT name, type, status, country_code, town, state, postcode, address, contact_phone FROM units WHERE brand_id = $1 AND id = $2", [brandId, input.id]))[0];
    if (!cur) throw new BranchError("Branch not found.");
    const type = cur.type === "hq" ? "hq" : input.type;                 // HQ stays HQ
    if (type !== "hq" && (!BRANCH_TYPES[type] || type === "hq")) throw new BranchError("Choose a branch type.");
    if (cur.type === "hq" && input.status === "closed") throw new BranchError("HQ can't be closed.");
    // Reopening a closed branch counts against the package again.
    if (cur.status === "closed" && input.status !== "closed") await assertWithinLimit(tx, brandId, "branches");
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
