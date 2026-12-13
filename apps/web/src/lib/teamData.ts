// What the team screens need to offer roles and limits, decided by the package.
import { listRoles, packageLevel, type Tx, type RoleView } from "@rakancode/core";

export interface ScopeOption { value: string; label: string }
export interface PickerData { roles: RoleView[]; scopes: ScopeOption[]; branchScopes: ScopeOption[]; level: number }

export async function pickerData(tx: Tx, brandId: string): Promise<PickerData> {
  const level = await packageLevel(tx, brandId);
  const roles = (await listRoles(tx, brandId)).filter((r) => r.id !== "owner");
  const scopes: ScopeOption[] = [{ value: "brand", label: "Whole brand" }];
  if (level >= 2) for (const p of await tx.query<{ id: string; name: string }>("SELECT id, name FROM pipelines WHERE active ORDER BY position"))
    scopes.push({ value: `pipeline:${p.id}`, label: `Pipeline: ${p.name}` });
  const branchScopes: ScopeOption[] = [];
  if (level >= 3) for (const u of await tx.query<{ id: string; name: string }>("SELECT id, name FROM units WHERE status <> 'closed' ORDER BY type = 'hq' DESC, name"))
    branchScopes.push({ value: `unit:${u.id}`, label: `Branch: ${u.name}` });
  if (level >= 4) for (const c of await tx.query<{ code: string; name: string }>("SELECT code, name FROM countries WHERE status <> 'closed' ORDER BY name"))
    scopes.push({ value: `country:${c.code}`, label: `Country: ${c.name}` });
  return { roles, scopes: [...scopes, ...branchScopes], branchScopes, level };
}
