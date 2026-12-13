// Creating a brand: the sign-up path for every customer, and how CIY.Club itself is set up.
import type { Database, Tx } from "./db";
import { withBrand } from "./db";
import { audit } from "./audit";
import { addPipeline, normalisePhone } from "./leads";

export interface NewBrand {
  /** mobile: as typed; saved as digits with the head country's calling code unless it has its own. */
  owner: { id?: string; email: string; name: string; mobile?: string | null };
  brand: { name: string; slug: string; packageId?: string; headCountry: { code: string; name: string; callingCode: string; languages?: string[] } };
}

export interface CreatedBrand { brandId: string; ownerId: string; membershipId: string; hqUnitId: string }

/** Creates (or reuses) the owner, the brand, its head country and HQ, and makes the owner its brand owner. */
export async function createBrand(db: Database, input: NewBrand): Promise<CreatedBrand> {
  const email = input.owner.email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("A valid email is needed");
  const slug = input.brand.slug.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(slug)) throw new Error("The brand's short name uses 2 to 41 lower-case letters, digits or dashes");
  const ownerId = input.owner.id ?? crypto.randomUUID();
  const brandId = crypto.randomUUID();

  // The person: acting as them so their own row is visible to them.
  const existing = await withBrand(db, { userId: ownerId }, async (tx) => {
    const r = await tx.query<{ id: string }>("SELECT id FROM users WHERE id = $1", [ownerId]);
    if (!r.length) await tx.query("INSERT INTO users (id, email, name) VALUES ($1, $2, $3)", [ownerId, email, input.owner.name.trim()]);
    return r.length > 0;
  });
  void existing;

  return withBrand(db, { brandId, userId: ownerId }, async (tx: Tx) => {
    const c = input.brand.headCountry;
    await tx.query("INSERT INTO brands (id, name, slug, package_id, head_country) VALUES ($1, $2, $3, $4, $5)",
      [brandId, input.brand.name.trim(), slug, input.brand.packageId ?? "starter", c.code]);
    await tx.query("INSERT INTO countries (brand_id, code, name, calling_code, languages) VALUES ($1, $2, $3, $4, $5)",
      [brandId, c.code, c.name, c.callingCode, c.languages ?? ["en"]]);
    const hq = await tx.query<{ id: string }>(
      "INSERT INTO units (brand_id, country_code, type, name) VALUES ($1, $2, 'hq', $3) RETURNING id", [brandId, c.code, `${input.brand.name.trim()} HQ`]);
    const mobile = input.owner.mobile ? normalisePhone(input.owner.mobile, c.callingCode) : null;
    if (input.owner.mobile && !mobile) throw new Error("Please enter a valid mobile number");
    const mem = await tx.query<{ id: string }>(
      "INSERT INTO memberships (brand_id, user_id, is_owner, home_country, full_name, mobile, can_see_prices) VALUES ($1, $2, true, $3, $4, $5, true) RETURNING id",
      [brandId, ownerId, c.code, input.owner.name.trim(), mobile]);
    await tx.query("INSERT INTO role_assignments (brand_id, membership_id, role_id, scope_type, created_by) VALUES ($1, $2, 'owner', 'brand', $3)",
      [brandId, mem[0]!.id, ownerId]);
    await audit(tx, brandId, { type: "user", id: ownerId }, { entity: "brands", entityId: brandId, action: "create", newValue: { name: input.brand.name, slug, package: input.brand.packageId ?? "starter" } });
    // Every brand starts with one simple pipeline, so leads have somewhere to go from day one.
    await addPipeline(tx, brandId, "basic", { type: "user", id: ownerId });
    return { brandId, ownerId, membershipId: mem[0]!.id, hqUnitId: hq[0]!.id };
  });
}
