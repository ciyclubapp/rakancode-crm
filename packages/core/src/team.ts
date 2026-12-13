// Team and roles: inviting people, accepting, changing roles and details, removing people, renaming
// roles and making custom ones. Every change is audited in the same transaction.
//
// Package rules (agreed 13 Dec 2026): standard roles on every package; limiting a role to a pipeline
// from Business; renaming roles from Business; custom roles and branch-limited roles from Network;
// country-limited roles and Super Admins on Global.
import type { Tx } from "./db";
import { audit, type Actor } from "./audit";
import { assertWithinLimit, packageLevel } from "./packages";
import { can, type AccessContext } from "./access";
import { sha256Hex, normaliseEmail, normalisePhone, reassignOpenLeads } from "./leads";

export const STANDARD_ROLES = ["owner", "manager", "admin", "sales", "marketing", "branch_owner", "branch_manager", "viewer"] as const;

/** Every permission a role can hold, in plain words, grouped for the role editor. Sensitive ones are marked. */
export const PERMISSIONS: { key: string; label: string; group: string; sensitive?: boolean }[] = [
  { key: "leads.view_all", label: "See all leads (in their countries)", group: "Leads" },
  { key: "leads.view_pipeline", label: "See leads in their pipelines", group: "Leads" },
  { key: "leads.view_unit", label: "See their branch's leads", group: "Leads" },
  { key: "leads.view_own", label: "See leads given to them", group: "Leads" },
  { key: "leads.edit", label: "Change leads (stage, details, notes)", group: "Leads" },
  { key: "leads.reassign", label: "Give leads to someone else", group: "Leads" },
  { key: "leads.import", label: "Add and import leads", group: "Leads" },
  { key: "data.cleanup", label: "Merge duplicate leads", group: "Leads" },
  { key: "messages.send", label: "Send messages to leads", group: "Messages" },
  { key: "sequences.manage", label: "Set up automatic follow-ups", group: "Messages" },
  { key: "sources.manage", label: "Manage lead sources and form links", group: "Marketing" },
  { key: "reports.sources", label: "Reports by source and campaign", group: "Reports" },
  { key: "reports.team", label: "Team and branch reports", group: "Reports" },
  { key: "reports.view", label: "See dashboards and totals", group: "Reports" },
  { key: "prices.see", label: "See prices and proposal amounts", group: "Sensitive", sensitive: true },
  { key: "users.manage", label: "Invite and remove people, give roles", group: "Sensitive", sensitive: true },
  { key: "pipelines.manage", label: "Add and change pipelines", group: "Settings", sensitive: true },
  { key: "branches.manage", label: "Add and change branches", group: "Settings", sensitive: true },
  { key: "settings.manage", label: "Brand settings", group: "Settings", sensitive: true },
  { key: "mika.manage", label: "Edit Mika's instructions", group: "Settings", sensitive: true },
  { key: "whatsapp.manage", label: "Manage WhatsApp numbers", group: "Settings", sensitive: true },
];
const KNOWN = new Set(PERMISSIONS.map((p) => p.key));
const SENSITIVE = new Set(PERMISSIONS.filter((p) => p.sensitive).map((p) => p.key));

export class TeamError extends Error {}

export interface RoleGrant { role: string; scopeType: "brand" | "pipeline" | "unit" | "country"; scopeId?: string | null }

export interface NewInvitation {
  fullName: string; email: string; mobile: string; mobileCallingCode: string;
  roles: RoleGrant[]; canSeePrices?: boolean; endsOn?: string | null; staffId?: string | null;
}

/** Roles a brand may give: the listed standard ones plus its own; never "owner" (ownership is transferred, not given). */
async function grantableRole(tx: Tx, brandId: string, roleId: string) {
  const r = await tx.query<{ id: string; brand_id: string | null; listed: boolean; permissions: string[] }>(
    "SELECT id, brand_id, listed, permissions FROM roles WHERE id = $1 AND (brand_id IS NULL OR brand_id = $2)", [roleId, brandId]);
  const role = r[0];
  if (!role || role.id === "owner" || (role.brand_id === null && !role.listed)) throw new TeamError("That role can't be given.");
  return role;
}

/**
 * Whom a person may manage: everyone (owners, Super Admins, brand-wide "Invite and remove people"), or
 * only people in their own branches (e.g. a Branch owner). Null: nobody.
 */
export type TeamReach = { all: true } | { all: false; units: Set<string> };

export function teamReach(giver: AccessContext): TeamReach | null {
  if (giver.isOwner || giver.isSuperAdmin || can(giver, "users.manage")) return { all: true };
  const units = new Set(giver.grants
    .filter((g) => g.scope.type === "unit" && (g.permissions.includes("users.manage") || g.permissions.includes("*")))
    .map((g) => (g.scope as { id: string }).id));
  return units.size ? { all: false, units } : null;
}

/** Everything a person may do in one branch (brand-wide grants count everywhere). */
function permsInUnit(giver: AccessContext, unit: string): Set<string> {
  const out = new Set<string>();
  for (const g of giver.grants) if (g.scope.type === "brand" || (g.scope.type === "unit" && g.scope.id === unit)) g.permissions.forEach((p) => out.add(p));
  return out;
}

type StoredGrant = { role?: string; role_id?: string; scope_type: string; scope_id: string | null };

/** Within reach: every one of the grants is a branch role in one of the manager's branches. */
function grantsInReach(grants: StoredGrant[], reach: TeamReach): boolean {
  if (reach.all) return true;
  return grants.length > 0 && grants.every((g) => g.scope_type === "unit" && !!g.scope_id && reach.units.has(g.scope_id));
}

async function memberInReach(tx: Tx, brandId: string, membershipId: string, reach: TeamReach): Promise<void> {
  if (reach.all) return;
  const grants = await tx.query<StoredGrant>("SELECT role_id, scope_type, scope_id FROM role_assignments WHERE brand_id = $1 AND membership_id = $2 AND ended_at IS NULL", [brandId, membershipId]);
  if (!grantsInReach(grants, reach)) throw new TeamError("You can only manage people in your own branches.");
}

async function invitationInReach(tx: Tx, brandId: string, invitationId: string, reach: TeamReach): Promise<void> {
  if (reach.all) return;
  const inv = (await tx.query<{ roles: StoredGrant[] }>("SELECT roles FROM invitations WHERE brand_id = $1 AND id = $2", [brandId, invitationId]))[0];
  if (!inv || !grantsInReach(inv.roles, reach)) throw new TeamError("You can only manage invitations to your own branches.");
}

/** Checks one grant against the package and against what the person giving it may do. */
async function checkGrant(tx: Tx, brandId: string, g: RoleGrant, giver: AccessContext, reach: TeamReach = { all: true }): Promise<string[]> {
  const role = await grantableRole(tx, brandId, g.role);
  const level = await packageLevel(tx, brandId);
  if (g.scopeType === "pipeline") {
    if (level < 2) throw new TeamError("Limiting a role to a pipeline needs the Business package or higher.");
    const p = await tx.query("SELECT 1 FROM pipelines WHERE brand_id = $1 AND id = $2", [brandId, g.scopeId ?? null]);
    if (!p[0]) throw new TeamError("Unknown pipeline.");
  } else if (g.scopeType === "unit") {
    if (level < 3) throw new TeamError("Branch roles need the Network package or higher.");
    const u = await tx.query("SELECT 1 FROM units WHERE brand_id = $1 AND id::text = $2", [brandId, g.scopeId ?? ""]);
    if (!u[0]) throw new TeamError("Unknown branch.");
  } else if (g.scopeType === "country") {
    if (level < 4) throw new TeamError("Country roles need the Global package.");
    const c = await tx.query("SELECT 1 FROM countries WHERE brand_id = $1 AND code = $2", [brandId, g.scopeId ?? ""]);
    if (!c[0]) throw new TeamError("Unknown country.");
  } else if (g.scopeType === "brand") {
    if (g.role === "branch_manager" || g.role === "branch_owner") throw new TeamError("A branch role needs a branch.");
  }
  // A branch-level manager gives only roles in their own branches, and only roles below their own:
  // nothing they can't do there themselves, and no team managing.
  if (!reach.all) {
    if (g.scopeType !== "unit" || !g.scopeId || !reach.units.has(g.scopeId)) throw new TeamError("You can only give roles in your own branches.");
    const mine = permsInUnit(giver, g.scopeId);
    if (role.permissions.includes("users.manage") || role.permissions.includes("*") || role.permissions.some((p) => !mine.has(p))) {
      throw new TeamError("You can only give roles below your own.");
    }
  }
  // Nobody hands out sensitive access (prices, team, settings) they don't have themselves. Ordinary
  // permissions are fine: an Admin invites Sales people without sending messages themselves.
  if (!giver.isOwner && !giver.isSuperAdmin) {
    const missing = role.permissions.filter((p) => p === "*" || (SENSITIVE.has(p) && !can(giver, p)));
    if (missing.length) throw new TeamError("You can't give a role with more access than your own.");
  }
  return role.permissions;
}

function requireManager(giver: AccessContext): TeamReach {
  const reach = teamReach(giver);
  if (!reach) throw new TeamError("You can't manage the team.");
  return reach;
}

function newToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Creates an invitation and returns its secret token (shown once, as a link). */
export async function invite(tx: Tx, brandId: string, inv: NewInvitation, giver: AccessContext): Promise<{ invitationId: string; token: string }> {
  const reach = requireManager(giver);
  const email = normaliseEmail(inv.email);
  if (!email) throw new TeamError("Please enter a valid email.");
  const mobile = normalisePhone(inv.mobile, inv.mobileCallingCode.replace(/\D/g, ""));
  if (!mobile) throw new TeamError("Please enter a valid mobile number.");
  const name = inv.fullName.trim();
  if (name.length < 2) throw new TeamError("Please enter the full name.");
  if (!inv.roles.length) throw new TeamError("Choose at least one role.");
  if (inv.canSeePrices && !giver.isOwner && !giver.isSuperAdmin && !can(giver, "prices.see")) throw new TeamError("You can't let others see prices.");
  if (inv.endsOn && !/^\d{4}-\d{2}-\d{2}$/.test(inv.endsOn)) throw new TeamError("End date must be a date.");
  for (const g of inv.roles) await checkGrant(tx, brandId, g, giver, reach);
  const already = await tx.query(
    "SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.brand_id = $1 AND m.active AND u.email = $2", [brandId, email]);
  if (already[0]) throw new TeamError("This person is already in the team.");
  await tx.query("UPDATE invitations SET revoked_at = now() WHERE brand_id = $1 AND email = $2 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at <= now()", [brandId, email]);
  const open = await tx.query("SELECT 1 FROM invitations WHERE brand_id = $1 AND email = $2 AND accepted_at IS NULL AND revoked_at IS NULL", [brandId, email]);
  if (open[0]) throw new TeamError("This person already has an open invitation. Cancel it first to send a new one.");
  await assertWithinLimit(tx, brandId, "users");
  const token = newToken();
  const id = crypto.randomUUID();
  const roles = inv.roles.map((g) => ({ role: g.role, scope_type: g.scopeType, scope_id: g.scopeType === "brand" ? null : g.scopeId ?? null }));
  await tx.query(
    `INSERT INTO invitations (id, brand_id, email, full_name, mobile, roles, can_see_prices, ends_on, staff_id, token_hash, invited_by)
     VALUES ($1, $2, $3, $4, $5, $6::text::jsonb, $7, $8, $9, $10, $11)`,
    [id, brandId, email, name, mobile, JSON.stringify(roles), !!inv.canSeePrices, inv.endsOn || null, inv.staffId?.trim() || null, await sha256Hex(token), giver.userId]);
  await audit(tx, brandId, { type: "user", id: giver.userId }, { entity: "invitation", entityId: id, action: "create", newValue: { email, roles, can_see_prices: !!inv.canSeePrices, ends_on: inv.endsOn || null } });
  return { invitationId: id, token };
}

export async function revokeInvitation(tx: Tx, brandId: string, invitationId: string, giver: AccessContext): Promise<void> {
  await invitationInReach(tx, brandId, invitationId, requireManager(giver));
  const r = await tx.query<{ id: string }>("UPDATE invitations SET revoked_at = now() WHERE brand_id = $1 AND id = $2 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING id", [brandId, invitationId]);
  if (!r[0]) throw new TeamError("This invitation is no longer open.");
  await audit(tx, brandId, { type: "user", id: giver.userId }, { entity: "invitation", entityId: invitationId, action: "revoke" });
}

/** A fresh link for an open invitation (the old link stops working). */
export async function newInvitationLink(tx: Tx, brandId: string, invitationId: string, giver: AccessContext): Promise<string> {
  await invitationInReach(tx, brandId, invitationId, requireManager(giver));
  const token = newToken();
  const r = await tx.query<{ id: string }>(
    `UPDATE invitations SET token_hash = $3, expires_at = now() + interval '14 days'
      WHERE brand_id = $1 AND id = $2 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING id`, [brandId, invitationId, await sha256Hex(token)]);
  if (!r[0]) throw new TeamError("This invitation is no longer open.");
  await audit(tx, brandId, { type: "user", id: giver.userId }, { entity: "invitation", entityId: invitationId, action: "new_link" });
  return token;
}

export interface PendingInvitation { id: string; full_name: string; email: string; mobile: string; roles: { role: string; scope_type: string; scope_id: string | null }[]; created_at: string; expires_at: string; expired: boolean }

export async function listInvitations(tx: Tx, brandId: string): Promise<PendingInvitation[]> {
  return tx.query<PendingInvitation>(
    `SELECT id, full_name, email, mobile, roles, created_at, expires_at, (expires_at <= now()) AS expired FROM invitations
      WHERE brand_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL ORDER BY created_at DESC`, [brandId]);
}

export interface InvitationView { invitationId: string; brandId: string; brandName: string; email: string; fullName: string; mobile: string }

/** What the join page may show for a token, or null. Safe before the person belongs to any brand. */
export async function invitationForToken(tx: Tx, token: string): Promise<InvitationView | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const r = await tx.query<{ invitation_id: string; brand_id: string; brand_name: string; email: string; full_name: string; mobile: string }>(
    "SELECT * FROM invitation_for_token($1)", [await sha256Hex(token)]);
  const v = r[0];
  return v ? { invitationId: v.invitation_id, brandId: v.brand_id, brandName: v.brand_name, email: v.email, fullName: v.full_name, mobile: v.mobile } : null;
}

/**
 * The signed-in person joins the brand. Run inside withBrand(invitation's brand, the person). The token
 * must be valid and the person's sign-in email must be the invited one.
 */
export async function acceptInvitation(tx: Tx, token: string, user: { id: string; email: string },
  details: { fullName: string; mobile: string; mobileCallingCode: string; language?: string | null; photo?: string | null }): Promise<{ brandId: string; membershipId: string }> {
  const hash = await sha256Hex(token);
  const inv = (await tx.query<{ id: string; brand_id: string; email: string; roles: { role: string; scope_type: string; scope_id: string | null }[];
    can_see_prices: boolean; ends_on: string | null; staff_id: string | null; invited_by: string }>(
    `SELECT id, brand_id, email, roles, can_see_prices, ends_on::text, staff_id, invited_by FROM invitations
      WHERE token_hash = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now() FOR UPDATE`, [hash]))[0];
  if (!inv) throw new TeamError("This invitation is no longer valid. Ask for a new one.");
  if (inv.email !== user.email.toLowerCase()) throw new TeamError(`This invitation is for ${inv.email}. Sign in with that email to accept it.`);
  const mobile = normalisePhone(details.mobile, details.mobileCallingCode.replace(/\D/g, ""));
  if (!mobile) throw new TeamError("Please enter a valid mobile number.");
  const name = details.fullName.trim() || user.email;
  if (details.photo && (!details.photo.startsWith("data:image/") || details.photo.length > 300000)) throw new TeamError("The photo is too large.");
  const home = (await tx.query<{ head_country: string | null }>("SELECT head_country FROM brands WHERE id = $1", [inv.brand_id]))[0]?.head_country ?? null;

  const existing = (await tx.query<{ id: string; active: boolean }>("SELECT id, active FROM memberships WHERE brand_id = $1 AND user_id = $2", [inv.brand_id, user.id]))[0];
  let membershipId: string;
  if (existing?.active) throw new TeamError("You are already in this team.");
  if (existing) {
    membershipId = existing.id;
    await tx.query(
      `UPDATE memberships SET active = true, left_at = NULL, full_name = $2, mobile = $3, can_see_prices = $4, ends_on = $5, language = $6,
              photo = coalesce($7, photo), available_for_leads = true WHERE id = $1`,
      [membershipId, name, mobile, inv.can_see_prices, inv.ends_on, details.language ?? null, details.photo ?? null]);
  } else {
    membershipId = crypto.randomUUID();
    await tx.query(
      `INSERT INTO memberships (id, brand_id, user_id, home_country, full_name, mobile, can_see_prices, ends_on, language, photo)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [membershipId, inv.brand_id, user.id, home, name, mobile, inv.can_see_prices, inv.ends_on, details.language ?? null, details.photo ?? null]);
  }
  if (inv.staff_id) {
    const taken = await tx.query("SELECT 1 FROM memberships WHERE id <> $2 AND (staff_id = $1 OR $1 = ANY(former_staff_ids))", [inv.staff_id, membershipId]);
    if (!taken[0]) await tx.query("UPDATE memberships SET staff_id = $2 WHERE id = $1", [membershipId, inv.staff_id]);
  }
  for (const g of inv.roles) {
    await tx.query(
      "INSERT INTO role_assignments (brand_id, membership_id, role_id, scope_type, scope_id, ends_on, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7)",
      [inv.brand_id, membershipId, g.role, g.scope_type, g.scope_id, inv.ends_on, inv.invited_by]);
  }
  await tx.query("UPDATE invitations SET accepted_at = now(), accepted_by = $2 WHERE id = $1", [inv.id, user.id]);
  await audit(tx, inv.brand_id, { type: "user", id: user.id }, { entity: "memberships", entityId: membershipId, action: "join", newValue: { invitation: inv.id, roles: inv.roles } });
  return { brandId: inv.brand_id, membershipId };
}

/** Replaces a person's roles. The owner's own roles can't be changed here. */
export async function setRoles(tx: Tx, brandId: string, membershipId: string, roles: RoleGrant[], endsOn: string | null, giver: AccessContext): Promise<void> {
  const reach = requireManager(giver);
  const m = (await tx.query<{ is_owner: boolean }>("SELECT is_owner FROM memberships WHERE brand_id = $1 AND id = $2 AND active", [brandId, membershipId]))[0];
  if (!m) throw new TeamError("Person not found.");
  if (m.is_owner) throw new TeamError("The owner's access can't be changed.");
  if (membershipId === giver.membershipId) throw new TeamError("Ask someone else to change your own roles.");
  if (!roles.length) throw new TeamError("Choose at least one role, or remove the person.");
  await memberInReach(tx, brandId, membershipId, reach);
  for (const g of roles) await checkGrant(tx, brandId, g, giver, reach);
  const before = await tx.query("SELECT role_id, scope_type, scope_id FROM role_assignments WHERE membership_id = $1 AND ended_at IS NULL ORDER BY created_at", [membershipId]);
  await tx.query("UPDATE role_assignments SET ended_at = now() WHERE membership_id = $1 AND ended_at IS NULL", [membershipId]);
  for (const g of roles) {
    await tx.query(
      "INSERT INTO role_assignments (brand_id, membership_id, role_id, scope_type, scope_id, ends_on, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7)",
      [brandId, membershipId, g.role, g.scopeType, g.scopeType === "brand" ? null : g.scopeId ?? null, endsOn || null, giver.userId]);
  }
  await tx.query("UPDATE memberships SET ends_on = $2 WHERE id = $1", [membershipId, endsOn || null]);
  await audit(tx, brandId, { type: "user", id: giver.userId }, { entity: "memberships", entityId: membershipId, action: "roles", oldValue: before, newValue: { roles, ends_on: endsOn } });
}

export interface MemberDetails { fullName?: string; mobile?: string; mobileCallingCode?: string; canSeePrices?: boolean; availableForLeads?: boolean; language?: string | null; photo?: string | null }

/** People change their own details; managers change others'. Only managers change "can see prices". */
export async function updateMember(tx: Tx, brandId: string, membershipId: string, d: MemberDetails, actor: AccessContext): Promise<void> {
  const self = membershipId === actor.membershipId;
  if (!self) await memberInReach(tx, brandId, membershipId, requireManager(actor));
  if (d.canSeePrices !== undefined) {
    if (self && !actor.isOwner) throw new TeamError("Ask a manager to change who sees prices.");
    if (!actor.isOwner && !actor.isSuperAdmin && !can(actor, "prices.see")) throw new TeamError("You can't let others see prices.");
  }
  const cur = (await tx.query<Record<string, unknown>>(
    "SELECT full_name, mobile, can_see_prices, available_for_leads, language FROM memberships WHERE brand_id = $1 AND id = $2 AND active", [brandId, membershipId]))[0];
  if (!cur) throw new TeamError("Person not found.");
  const sets: string[] = [];
  const params: unknown[] = [membershipId];
  const set = (col: string, v: unknown) => { params.push(v); sets.push(`${col} = $${params.length}`); };
  const changes: Record<string, [unknown, unknown]> = {};
  if (d.fullName !== undefined) {
    const n = d.fullName.trim();
    if (n.length < 2) throw new TeamError("Please enter the full name.");
    set("full_name", n); changes.full_name = [cur.full_name, n];
  }
  if (d.mobile !== undefined) {
    const m = normalisePhone(d.mobile, (d.mobileCallingCode ?? "").replace(/\D/g, ""));
    if (!m) throw new TeamError("Please enter a valid mobile number.");
    set("mobile", m); changes.mobile = [cur.mobile, m];
  }
  if (d.canSeePrices !== undefined) { set("can_see_prices", d.canSeePrices); changes.can_see_prices = [cur.can_see_prices, d.canSeePrices]; }
  if (d.availableForLeads !== undefined) { set("available_for_leads", d.availableForLeads); changes.available_for_leads = [cur.available_for_leads, d.availableForLeads]; }
  if (d.language !== undefined) { set("language", d.language || null); changes.language = [cur.language, d.language || null]; }
  if (d.photo !== undefined) {
    if (d.photo && (!d.photo.startsWith("data:image/") || d.photo.length > 300000)) throw new TeamError("The photo is too large.");
    set("photo", d.photo || null); changes.photo = ["", d.photo ? "(new photo)" : null];
  }
  if (!sets.length) return;
  await tx.query(`UPDATE memberships SET ${sets.join(", ")} WHERE id = $1`, params);
  await audit(tx, brandId, { type: "user", id: actor.userId }, { entity: "memberships", entityId: membershipId, action: "update", oldValue: Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v[0]])), newValue: Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v[1]])) });
}

/**
 * Removes a person: they lose access at once, their history stays, and their open leads go to
 * colleagues by the usual routing (or to the owner).
 */
export async function removeMember(tx: Tx, brandId: string, membershipId: string, giver: AccessContext): Promise<{ leadsMoved: number }> {
  const reach = requireManager(giver);
  const m = (await tx.query<{ is_owner: boolean }>("SELECT is_owner FROM memberships WHERE brand_id = $1 AND id = $2 AND active", [brandId, membershipId]))[0];
  if (!m) throw new TeamError("Person not found.");
  if (m.is_owner) throw new TeamError("The owner can't be removed.");
  if (membershipId === giver.membershipId) throw new TeamError("You can't remove yourself.");
  await memberInReach(tx, brandId, membershipId, reach);
  await tx.query("UPDATE memberships SET active = false, left_at = now(), available_for_leads = false WHERE id = $1", [membershipId]);
  await tx.query("UPDATE role_assignments SET ended_at = now() WHERE membership_id = $1 AND ended_at IS NULL", [membershipId]);
  const moved = await reassignOpenLeads(tx, brandId, membershipId, { type: "user", id: giver.userId });
  await audit(tx, brandId, { type: "user", id: giver.userId }, { entity: "memberships", entityId: membershipId, action: "remove", newValue: { leads_moved: moved } });
  return { leadsMoved: moved };
}

/** A brand's own name for a standard role (Business and up). Empty label goes back to the standard name. */
export async function renameRole(tx: Tx, brandId: string, roleId: string, label: string, giver: AccessContext): Promise<void> {
  if (!giver.isOwner && !giver.isSuperAdmin && !can(giver, "settings.manage")) throw new TeamError("You can't rename roles.");
  if ((await packageLevel(tx, brandId)) < 2) throw new TeamError("Renaming roles needs the Business package or higher.");
  if (!(STANDARD_ROLES as readonly string[]).includes(roleId)) throw new TeamError("Only standard roles are renamed; edit your own roles directly.");
  const l = label.trim();
  if (!l) await tx.query("DELETE FROM role_labels WHERE brand_id = $1 AND role_id = $2", [brandId, roleId]);
  else {
    if (l.length < 2 || l.length > 60) throw new TeamError("A role name is 2 to 60 characters.");
    await tx.query("INSERT INTO role_labels (brand_id, role_id, label) VALUES ($1, $2, $3) ON CONFLICT (brand_id, role_id) DO UPDATE SET label = EXCLUDED.label", [brandId, roleId, l]);
  }
  await audit(tx, brandId, { type: "user", id: giver.userId }, { entity: "role", entityId: roleId, action: "rename", newValue: l || null });
}

/** A brand's own role (Network and up), built from the permission list. Nobody makes a role with more than they have. */
export async function saveCustomRole(tx: Tx, brandId: string, role: { id?: string | null; name: string; description?: string; permissions: string[] }, giver: AccessContext): Promise<string> {
  if (!giver.isOwner && !giver.isSuperAdmin && !can(giver, "users.manage")) throw new TeamError("You can't manage roles.");
  if ((await packageLevel(tx, brandId)) < 3) throw new TeamError("Custom roles need the Network package or higher.");
  const name = role.name.trim();
  if (name.length < 2 || name.length > 60) throw new TeamError("A role name is 2 to 60 characters.");
  const perms = [...new Set(role.permissions)];
  if (!perms.length) throw new TeamError("Tick at least one permission.");
  const unknown = perms.filter((p) => !KNOWN.has(p));
  if (unknown.length) throw new TeamError(`Unknown permission: ${unknown.join(", ")}`);
  if (!giver.isOwner && !giver.isSuperAdmin && perms.some((p) => SENSITIVE.has(p) && !can(giver, p))) throw new TeamError("You can't make a role with more access than your own.");
  const sensitive = perms.some((p) => PERMISSIONS.find((x) => x.key === p)?.sensitive);
  if (role.id) {
    const r = await tx.query<{ id: string }>(
      "UPDATE roles SET name = $3, description = $4, permissions = $5, sensitive = $6 WHERE id = $1 AND brand_id = $2 RETURNING id",
      [role.id, brandId, name, role.description?.trim() ?? "", perms, sensitive]);
    if (!r[0]) throw new TeamError("Role not found.");
    await audit(tx, brandId, { type: "user", id: giver.userId }, { entity: "role", entityId: role.id, action: "update", newValue: { name, permissions: perms } });
    return role.id;
  }
  const id = `c_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  await tx.query("INSERT INTO roles (id, brand_id, name, permissions, sensitive, position, description) VALUES ($1, $2, $3, $4, $5, 50, $6)",
    [id, brandId, name, perms, sensitive, role.description?.trim() ?? ""]);
  await audit(tx, brandId, { type: "user", id: giver.userId }, { entity: "role", entityId: id, action: "create", newValue: { name, permissions: perms } });
  return id;
}

export interface TeamMember {
  membership_id: string; user_id: string; full_name: string | null; email: string; mobile: string | null; is_owner: boolean;
  staff_id: string | null; can_see_prices: boolean; available_for_leads: boolean; ends_on: string | null; photo: string | null; language: string | null;
  roles: { role: string; name: string; scope_type: string; scope_id: string | null; scope_name: string | null }[];
  open_leads: number;
}

export async function listTeam(tx: Tx, brandId: string): Promise<TeamMember[]> {
  return tx.query<TeamMember>(
    `SELECT m.id AS membership_id, m.user_id, coalesce(m.full_name, u.name) AS full_name, u.email, m.mobile, m.is_owner, m.staff_id,
            m.can_see_prices, m.available_for_leads, m.ends_on::text, m.photo, m.language,
            coalesce((SELECT json_agg(json_build_object('role', a.role_id, 'name', coalesce(l.label, r.name), 'scope_type', a.scope_type, 'scope_id', a.scope_id,
                         'scope_name', CASE a.scope_type WHEN 'pipeline' THEN (SELECT p.name FROM pipelines p WHERE p.id::text = a.scope_id)
                                                         WHEN 'unit' THEN (SELECT un.name FROM units un WHERE un.id::text = a.scope_id)
                                                         WHEN 'country' THEN a.scope_id END) ORDER BY r.position)
                        FROM role_assignments a JOIN roles r ON r.id = a.role_id
                        LEFT JOIN role_labels l ON l.brand_id = a.brand_id AND l.role_id = a.role_id
                       WHERE a.membership_id = m.id AND a.ended_at IS NULL), '[]'::json) AS roles,
            (SELECT count(*)::int FROM leads ld WHERE ld.owner_membership_id = m.id AND ld.outcome = 'open') AS open_leads
       FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.brand_id = $1 AND m.active
      ORDER BY m.is_owner DESC, coalesce(m.full_name, u.name)`, [brandId]);
}

export interface RoleView { id: string; name: string; standard_name: string; description: string; permissions: string[]; custom: boolean; sensitive: boolean }

/** Roles this brand can give, with its own names. */
export async function listRoles(tx: Tx, brandId: string): Promise<RoleView[]> {
  return tx.query<RoleView>(
    `SELECT r.id, coalesce(l.label, r.name) AS name, r.name AS standard_name, r.description, r.permissions, (r.brand_id IS NOT NULL) AS custom, r.sensitive
       FROM roles r LEFT JOIN role_labels l ON l.brand_id = $1 AND l.role_id = r.id
      WHERE (r.brand_id IS NULL AND r.listed) OR r.brand_id = $1
      ORDER BY r.position, r.name`, [brandId]);
}
