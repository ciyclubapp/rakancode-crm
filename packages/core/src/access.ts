// Who may do what inside a brand. Brand owners and Super Admins may do everything in their brand;
// everyone else gets the union of their active role assignments, each limited to its scope.
import type { Tx } from "./db";

export type Scope = { type: "brand" } | { type: "country"; id: string } | { type: "unit"; id: string } | { type: "pipeline"; id: string };

export interface Grant { roleId?: string; permissions: string[]; scope: Scope; unitCountry?: string | null }
export interface AccessContext {
  brandId: string; userId: string; membershipId: string;
  isOwner: boolean; isSuperAdmin: boolean; staffId: string | null; homeCountry: string | null;
  /** The per-person "Can see prices" tick, on top of roles. */
  canSeePrices: boolean;
  grants: Grant[];
}

export async function loadAccess(tx: Tx, brandId: string, userId: string, today: string): Promise<AccessContext | null> {
  const m = await tx.query<{ id: string; is_owner: boolean; super_admin_id: string | null; staff_id: string | null; home_country: string | null; can_see_prices: boolean }>(
    "SELECT id, is_owner, super_admin_id, staff_id, home_country, can_see_prices FROM memberships WHERE brand_id = $1 AND user_id = $2 AND active AND (ends_on IS NULL OR ends_on >= $3::date)", [brandId, userId, today]);
  const mem = m[0];
  if (!mem) return null;
  // A suspended branch gives no access, except to its own Branch owner when they suspended it themselves.
  const rows = await tx.query<{ role_id: string; permissions: string[]; scope_type: string; scope_id: string | null; unit_country: string | null }>(
    `SELECT r.id AS role_id, r.permissions, a.scope_type, a.scope_id, u.country_code AS unit_country
       FROM role_assignments a JOIN roles r ON r.id = a.role_id
       LEFT JOIN units u ON a.scope_type = 'unit' AND u.id::text = a.scope_id
      WHERE a.membership_id = $1 AND a.ended_at IS NULL AND (a.ends_on IS NULL OR a.ends_on >= $2::date)
        AND NOT coalesce(u.status = 'suspended' AND (u.suspended_by = 'hq' OR r.id <> 'branch_owner'), false)`, [mem.id, today]);
  return {
    brandId, userId, membershipId: mem.id, isOwner: mem.is_owner, isSuperAdmin: mem.super_admin_id !== null,
    staffId: mem.staff_id, homeCountry: mem.home_country, canSeePrices: mem.can_see_prices,
    grants: rows.map((r) => ({
      roleId: r.role_id, permissions: r.permissions, unitCountry: r.unit_country,
      scope: r.scope_type === "brand" ? { type: "brand" } : ({ type: r.scope_type, id: r.scope_id ?? "" } as Scope),
    })),
  };
}

/** Does any grant give `permission` for the target? A brand-wide grant covers every target. */
export function can(ctx: AccessContext, permission: string, target: { country?: string; unit?: string; pipeline?: string } = {}): boolean {
  if (ctx.isOwner || ctx.isSuperAdmin) return true;
  if (permission === "prices.see" && ctx.canSeePrices) return true;
  return ctx.grants.some((g) => {
    if (!g.permissions.includes(permission) && !g.permissions.includes("*")) return false;
    switch (g.scope.type) {
      case "brand": return true;
      case "country": return target.country === g.scope.id;
      case "unit": return target.unit === g.scope.id;
      case "pipeline": return target.pipeline === g.scope.id;
    }
  });
}

/** Countries a person works in: all for owners and Super Admins, else their home country plus scoped grants. */
export function visibleCountries(ctx: AccessContext, all: string[]): string[] {
  if (ctx.isOwner || ctx.isSuperAdmin) return all;
  if (ctx.grants.some((g) => g.scope.type === "brand")) return ctx.homeCountry ? [ctx.homeCountry] : all;
  const set = new Set<string>(ctx.homeCountry ? [ctx.homeCountry] : []);
  for (const g of ctx.grants) {
    if (g.scope.type === "country") set.add(g.scope.id);
    if (g.scope.type === "unit" && g.unitCountry) set.add(g.unitCountry);
  }
  return all.filter((c) => set.has(c));
}
