// The Master Admin console: every brand at a glance, a brand's package and status, the private visit
// log. Changes go through withPlatform in write mode: a reason is required, the visit is logged
// privately, and the change also lands in the brand's own change history (as "platform").
import { withMaster, withPlatform, type Database } from "./db";
import { audit } from "./audit";

export interface BrandRow {
  id: string; name: string; slug: string; package_id: string; package_name: string; status: string; created_at: string;
  owner_email: string | null; owner_name: string | null; people: number; leads: number; leads_30d: number; countries: string[];
}

export async function listBrands(db: Database, masterId: string): Promise<BrandRow[]> {
  return withMaster(db, masterId, (tx) => tx.query<BrandRow>(
    `SELECT b.id, b.name, b.slug, b.package_id, p.name AS package_name, b.status, b.created_at,
            ou.email AS owner_email, coalesce(om.full_name, ou.name) AS owner_name,
            (SELECT count(*)::int FROM memberships m WHERE m.brand_id = b.id AND m.active) AS people,
            (SELECT count(*)::int FROM leads l WHERE l.brand_id = b.id) AS leads,
            (SELECT count(*)::int FROM leads l WHERE l.brand_id = b.id AND l.created_at > now() - interval '30 days') AS leads_30d,
            coalesce((SELECT array_agg(c.code ORDER BY c.code) FROM countries c WHERE c.brand_id = b.id AND c.status <> 'closed'), '{}') AS countries
       FROM brands b JOIN packages p ON p.id = b.package_id
       LEFT JOIN memberships om ON om.brand_id = b.id AND om.is_owner AND om.active
       LEFT JOIN users ou ON ou.id = om.user_id
      ORDER BY b.created_at DESC`));
}

export interface PackageRow { id: string; name: string; position: number; features: string[]; limits: Record<string, number | string | null>; brands: number }

export async function listPackages(db: Database, masterId: string): Promise<PackageRow[]> {
  return withMaster(db, masterId, (tx) => tx.query<PackageRow>(
    "SELECT p.id, p.name, p.position, p.features, p.limits, (SELECT count(*)::int FROM brands b WHERE b.package_id = p.id) AS brands FROM packages p ORDER BY p.position"));
}

export interface VisitRow { id: number; brand_name: string; brand_id: string; mode: string; reason: string; detail: unknown; at: string; master_email: string }

export async function listVisits(db: Database, masterId: string, limit = 200): Promise<VisitRow[]> {
  return withMaster(db, masterId, (tx) => tx.query<VisitRow>(
    `SELECT v.id, b.name AS brand_name, v.brand_id, v.mode, v.reason, v.detail, v.at, u.email AS master_email
       FROM platform_access_log v JOIN brands b ON b.id = v.brand_id JOIN users u ON u.id = v.master_id
      ORDER BY v.id DESC LIMIT $1`, [limit]));
}

export interface BrandDetail {
  brand: BrandRow;
  usage: { users: number; pipelines: number; countries: number; branches: number; leads_this_month: number };
  people: { name: string | null; email: string; roles: string[]; is_owner: boolean }[];
  pipelines: { key: string; name: string; leads: number }[];
}

/** One brand, opened for support: read-only, with a reason, logged privately. */
export async function openBrand(db: Database, masterId: string, brandId: string, reason: string): Promise<BrandDetail> {
  const brand = (await listBrands(db, masterId)).find((b) => b.id === brandId);
  if (!brand) throw new Error("Brand not found");
  return withPlatform(db, { masterId, brandId, mode: "read", reason, detail: { page: "brand" } }, async (tx) => {
    const usage = (await tx.query<BrandDetail["usage"]>(
      `SELECT (SELECT count(*)::int FROM memberships WHERE brand_id = $1 AND active) AS users,
              (SELECT count(*)::int FROM pipelines WHERE brand_id = $1 AND active) AS pipelines,
              (SELECT count(*)::int FROM countries WHERE brand_id = $1 AND status <> 'closed') AS countries,
              (SELECT count(*)::int FROM units WHERE brand_id = $1 AND status <> 'closed' AND type <> 'hq') AS branches,
              (SELECT count(*)::int FROM leads WHERE brand_id = $1 AND created_at >= date_trunc('month', now())) AS leads_this_month`, [brandId]))[0]!;
    const people = await tx.query<BrandDetail["people"][number]>(
      `SELECT coalesce(m.full_name, u.name) AS name, u.email, m.is_owner,
              coalesce((SELECT array_agg(r.name ORDER BY r.position) FROM role_assignments a JOIN roles r ON r.id = a.role_id WHERE a.membership_id = m.id AND a.ended_at IS NULL), '{}') AS roles
         FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.brand_id = $1 AND m.active ORDER BY m.is_owner DESC, 1`, [brandId]);
    const pipelines = await tx.query<BrandDetail["pipelines"][number]>(
      "SELECT p.key, p.name, (SELECT count(*)::int FROM leads l WHERE l.pipeline_id = p.id) AS leads FROM pipelines p WHERE p.brand_id = $1 AND p.active ORDER BY p.position", [brandId]);
    return { brand, usage, people, pipelines };
  });
}

export class PlatformError extends Error {}

/** Moves a brand to another package. Returns the limits it is now over, if any (it keeps working; it just can't add more). */
export async function changePackage(db: Database, masterId: string, brandId: string, packageId: string, reason: string): Promise<{ over: string[] }> {
  return withPlatform(db, { masterId, brandId, mode: "write", reason, detail: { action: "change_package", to: packageId } }, async (tx) => {
    const pkg = (await tx.query<{ id: string; limits: Record<string, number | null> }>("SELECT id, limits FROM packages WHERE id = $1", [packageId]))[0];
    if (!pkg) throw new PlatformError("Unknown package.");
    const cur = (await tx.query<{ package_id: string }>("SELECT package_id FROM brands WHERE id = $1", [brandId]))[0];
    if (!cur) throw new PlatformError("Brand not found.");
    if (cur.package_id === packageId) return { over: [] };
    await tx.query("UPDATE brands SET package_id = $2 WHERE id = $1", [brandId, packageId]);
    await audit(tx, brandId, { type: "platform", id: masterId }, { entity: "brands", entityId: brandId, action: "package", field: "package_id", oldValue: cur.package_id, newValue: packageId });
    const usage = (await tx.query<Record<string, number>>(
      `SELECT (SELECT count(*)::int FROM memberships WHERE brand_id = $1 AND active) AS users,
              (SELECT count(*)::int FROM pipelines WHERE brand_id = $1 AND active) AS pipelines,
              (SELECT count(*)::int FROM countries WHERE brand_id = $1 AND status <> 'closed') AS countries,
              (SELECT count(*)::int FROM units WHERE brand_id = $1 AND status <> 'closed' AND type <> 'hq') AS branches`, [brandId]))[0]!;
    const over = Object.entries(usage).filter(([k, n]) => typeof pkg.limits[k] === "number" && n > (pkg.limits[k] as number)).map(([k, n]) => `${k}: ${n} of ${pkg.limits[k]}`);
    return { over };
  });
}

/** Active, read-only (can sign in and look, can't change anything) or closed. */
export async function changeStatus(db: Database, masterId: string, brandId: string, status: "active" | "read_only" | "closed", reason: string): Promise<void> {
  if (!["active", "read_only", "closed"].includes(status)) throw new PlatformError("Unknown status.");
  await withPlatform(db, { masterId, brandId, mode: "write", reason, detail: { action: "change_status", to: status } }, async (tx) => {
    const cur = (await tx.query<{ status: string }>("SELECT status FROM brands WHERE id = $1", [brandId]))[0];
    if (!cur) throw new PlatformError("Brand not found.");
    if (cur.status === status) return;
    await tx.query("UPDATE brands SET status = $2 WHERE id = $1", [brandId, status]);
    await audit(tx, brandId, { type: "platform", id: masterId }, { entity: "brands", entityId: brandId, action: "status", field: "status", oldValue: cur.status, newValue: status });
  });
}

export async function isMaster(db: Database, userId: string): Promise<boolean> {
  try { await withMaster(db, userId, async () => null); return true; } catch { return false; }
}
