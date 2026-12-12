// Staff IDs (e.g. CIY.Club IDs: calling code + group digit + running number, "6011").
// For hub brands the ID comes from the hub at sign-in and Rakancode only records it.
// When an ID changes, the old one is kept as a Former ID and never reused.
import type { Tx } from "./db";
import { audit, type Actor } from "./audit";

/** Country of a staff ID by the longest matching calling code (calling codes are prefix-free per brand). */
export function countryOfStaffId(staffId: string, countries: { code: string; callingCode: string }[]): string | null {
  const sorted = [...countries].sort((a, b) => b.callingCode.length - a.callingCode.length);
  return sorted.find((c) => staffId.startsWith(c.callingCode))?.code ?? null;
}

export async function setStaffId(tx: Tx, brandId: string, membershipId: string, newId: string, actor: Actor): Promise<void> {
  if (!/^[0-9A-Za-z-]{2,20}$/.test(newId)) throw new Error("A staff ID is 2 to 20 letters, digits or dashes");
  const taken = await tx.query("SELECT 1 FROM memberships WHERE staff_id = $1 OR $1 = ANY(former_staff_ids)", [newId]);
  if (taken.length) throw new Error(`Staff ID ${newId} is already used or was used before`);
  const cur = await tx.query<{ staff_id: string | null }>("SELECT staff_id FROM memberships WHERE id = $1", [membershipId]);
  if (!cur[0]) throw new Error("Person not found in this brand");
  const old = cur[0].staff_id;
  await tx.query(
    `UPDATE memberships SET staff_id = $2,
       former_staff_ids = CASE WHEN $3::text IS NULL THEN former_staff_ids ELSE array_append(former_staff_ids, $3::text) END
     WHERE id = $1`, [membershipId, newId, old]);
  await audit(tx, brandId, actor, { entity: "memberships", entityId: membershipId, action: "update", field: "staff_id", oldValue: old, newValue: newId });
}
