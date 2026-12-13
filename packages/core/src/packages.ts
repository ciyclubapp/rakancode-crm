// Package features and limits, read from the database so the platform owner can change them without code.
import type { Tx } from "./db";

export interface PackageInfo { id: string; features: string[]; limits: Record<string, number | string | null> }

export async function brandPackage(tx: Tx, brandId: string): Promise<PackageInfo> {
  const r = await tx.query<PackageInfo>(
    "SELECT p.id, p.features, p.limits FROM brands b JOIN packages p ON p.id = b.package_id WHERE b.id = $1", [brandId]);
  if (!r[0]) throw new Error("Brand not found");
  return r[0];
}

/** Starter 1, Business 2, Network 3, Global 4 (the package's position). */
export async function packageLevel(tx: Tx, brandId: string): Promise<number> {
  const r = await tx.query<{ position: number }>("SELECT p.position FROM brands b JOIN packages p ON p.id = b.package_id WHERE b.id = $1", [brandId]);
  return r[0]?.position ?? 1;
}

export function hasFeature(p: PackageInfo, feature: string): boolean {
  return p.features.includes(feature);
}

const COUNTERS: Record<string, string> = {
  // People plus open invitations, so a full team can't be over-invited.
  users: `SELECT ((SELECT count(*) FROM memberships WHERE brand_id = $1 AND active)
               + (SELECT count(*) FROM invitations WHERE brand_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()))::int AS n`,
  branches: "SELECT count(*)::int AS n FROM units WHERE brand_id = $1 AND status <> 'closed' AND type <> 'hq'",
  countries: "SELECT count(*)::int AS n FROM countries WHERE brand_id = $1 AND status <> 'closed'",
  pipelines: "SELECT count(*)::int AS n FROM pipelines WHERE brand_id = $1 AND active",
};

export class LimitReached extends Error {
  constructor(public limit: string, public max: number) {
    super(`Your package allows ${max} ${limit}. Upgrade to add more.`);
  }
}

/** Throws LimitReached if adding `adding` more of `limit` would go over the package's limit. null = unlimited. */
export async function assertWithinLimit(tx: Tx, brandId: string, limit: keyof typeof COUNTERS, adding = 1): Promise<void> {
  const p = await brandPackage(tx, brandId);
  const max = p.limits[limit];
  if (max === null || max === undefined || typeof max !== "number") return;
  const n = (await tx.query<{ n: number }>(COUNTERS[limit]!, [brandId]))[0]?.n ?? 0;
  if (n + adding > max) throw new LimitReached(limit, max);
}
