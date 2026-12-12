// Change history. Always called with the same transaction as the change it records.
// JSON goes to the database as text and is converted there ($n::text::jsonb): drivers disagree on how
// they encode a string sent for a jsonb column, and this way both store real JSON.
import type { Tx } from "./db";

export interface Actor { type: "user" | "ai" | "system" | "platform"; id?: string | null }
export interface Change {
  entity: string; entityId: string; action: string; field?: string | null;
  oldValue?: unknown; newValue?: unknown;
}

export async function audit(tx: Tx, brandId: string, actor: Actor, c: Change): Promise<void> {
  await tx.query(
    `INSERT INTO audit_log (brand_id, actor_type, actor_id, entity, entity_id, action, field, old_value, new_value)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::text::jsonb, $9::text::jsonb)`,
    [brandId, actor.type, actor.id ?? null, c.entity, c.entityId, c.action, c.field ?? null,
     c.oldValue === undefined ? null : JSON.stringify(c.oldValue), c.newValue === undefined ? null : JSON.stringify(c.newValue)],
  );
}
