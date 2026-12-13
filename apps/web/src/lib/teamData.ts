// What the team screens need to offer roles and limits, decided by the package and by who is asking:
// a Branch owner sees only their own branches and only the roles they may give.
import { listRoles, packageLevel, teamReach, type Tx, type RoleView, type AccessContext } from "@rakancode/core";

export interface ScopeOption { value: string; label: string }
export interface PickerData { roles: RoleView[]; scopes: ScopeOption[]; branchScopes: ScopeOption[]; level: number; branchOnly: boolean }

/** Roles that only make sense in a branch. */
export const BRANCH_ROLES = new Set(["branch_owner", "branch_manager"]);

export async function pickerData(tx: Tx, brandId: string, giver?: AccessContext): Promise<PickerData> {
  const level = await packageLevel(tx, brandId);
  let roles = (await listRoles(tx, brandId)).filter((r) => r.id !== "owner");
  const reach = giver ? teamReach(giver) : { all: true as const };
  const scopes: ScopeOption[] = [{ value: "brand", label: "Whole brand" }];
  if (level >= 2) for (const p of await tx.query<{ id: string; name: string }>("SELECT id, name FROM pipelines WHERE active ORDER BY position"))
    scopes.push({ value: `pipeline:${p.id}`, label: `Pipeline: ${p.name}` });
  if (level >= 4) for (const c of await tx.query<{ code: string; name: string }>("SELECT code, name FROM countries WHERE status <> 'closed' ORDER BY name"))
    scopes.push({ value: `country:${c.code}`, label: `Country: ${c.name}` });
  let branchScopes: ScopeOption[] = [];
  if (level >= 3) branchScopes = (await tx.query<{ id: string; name: string }>("SELECT id, name FROM units WHERE status <> 'closed' ORDER BY type = 'hq' DESC, name"))
    .map((u) => ({ value: `unit:${u.id}`, label: u.name }));
  if (reach && !reach.all && giver) {
    // A branch-level manager: their branches only, and roles below their own (checked again on saving).
    branchScopes = branchScopes.filter((b) => reach.units.has(b.value.slice(5)));
    const mine = new Set(giver.grants.flatMap((g) => g.permissions));
    roles = roles.filter((r) => !r.permissions.includes("users.manage") && !r.permissions.includes("*") && r.permissions.every((p) => mine.has(p)));
    return { roles, scopes: [], branchScopes, level, branchOnly: true };
  }
  return { roles, scopes, branchScopes, level, branchOnly: false };
}
