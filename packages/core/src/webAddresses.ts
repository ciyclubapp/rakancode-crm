// A brand's own web addresses (white label sign-in). Looked up before sign-in through a narrow database
// function that returns only the public look; changed only by the Master Admin, with a reason, audited.
import type { Database, Tx } from "./db";
import { withMaster, withPlatform } from "./db";
import { audit } from "./audit";

import { brandImageUrl } from "./accent";

/** logo and favicon are image addresses (not the images). */
export interface HostLook { brandId: string; name: string; logo: string | null; accentColor: string | null; favicon: string | null; headerStyle: "both" | "logo" | "name"; nameFont: string | null; signInHeading: string | null; nameColor: string | null }

export class WebAddressError extends Error {}

export function normaliseHost(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let h = raw.trim().toLowerCase();
  h = h.replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/:\d+$/, "").replace(/\.$/, "");
  return /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(h) && h.length <= 253 ? h : null;
}

export async function lookForHost(tx: Tx, host: string | null): Promise<HostLook | null> {
  const h = normaliseHost(host);
  if (!h) return null;
  const r = (await tx.query<{ brand_id: string; name: string; logo_v: string | null; accent_color: string | null; favicon_v: string | null; header_style: "both" | "logo" | "name"; name_font: string | null; sign_in_heading: string | null; name_color: string | null }>(
    "SELECT * FROM brand_look_for_host($1)", [h]))[0];
  return r ? { brandId: r.brand_id, name: r.name, logo: brandImageUrl(r.brand_id, "logo", r.logo_v), accentColor: r.accent_color, favicon: brandImageUrl(r.brand_id, "favicon", r.favicon_v ?? r.logo_v), headerStyle: r.header_style, nameFont: r.name_font, signInHeading: r.sign_in_heading, nameColor: r.name_color } : null;
}

export async function listWebAddresses(db: Database, masterId: string, brandId: string): Promise<{ host: string; created_at: string }[]> {
  return withMaster(db, masterId, (tx) => tx.query("SELECT host, created_at FROM brand_web_addresses WHERE brand_id = $1 ORDER BY host", [brandId]));
}

export async function addWebAddress(db: Database, masterId: string, brandId: string, raw: string, reason: string): Promise<string> {
  const host = normaliseHost(raw);
  if (!host) throw new WebAddressError("Enter an address like crm.ciyclub.app.");
  return withPlatform(db, { masterId, brandId, mode: "write", reason, detail: { action: "add_web_address", host } }, async (tx) => {
    const taken = (await tx.query<{ brand_id: string }>("SELECT brand_id FROM brand_web_addresses WHERE host = $1", [host]))[0];
    if (taken) throw new WebAddressError(taken.brand_id === brandId ? "This brand already has that address." : "That address belongs to another brand.");
    await tx.query("INSERT INTO brand_web_addresses (host, brand_id, created_by) VALUES ($1, $2, $3)", [host, brandId, masterId]);
    await audit(tx, brandId, { type: "platform", id: masterId }, { entity: "brand", entityId: brandId, action: "add_web_address", newValue: { host } });
    return host;
  });
}

export async function removeWebAddress(db: Database, masterId: string, brandId: string, host: string, reason: string): Promise<void> {
  await withPlatform(db, { masterId, brandId, mode: "write", reason, detail: { action: "remove_web_address", host } }, async (tx) => {
    const r = await tx.query("DELETE FROM brand_web_addresses WHERE host = $1 AND brand_id = $2 RETURNING host", [host, brandId]);
    if (!r.length) throw new WebAddressError("Address not found.");
    await audit(tx, brandId, { type: "platform", id: masterId }, { entity: "brand", entityId: brandId, action: "remove_web_address", oldValue: { host } });
  });
}

/** The brand's own sending address (Master Admin only), or null for Rakancode's. */
export async function setMailFrom(db: Database, masterId: string, brandId: string, raw: string, reason: string): Promise<string | null> {
  const v = raw.trim().toLowerCase();
  if (v && !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(v)) throw new WebAddressError("Enter an address like no-reply@mail.ciyclub.app, or leave it empty.");
  return withPlatform(db, { masterId, brandId, mode: "write", reason, detail: { action: "set_mail_from", mail_from: v || null } }, async (tx) => {
    const old = (await tx.query<{ mail_from: string | null }>("SELECT mail_from FROM brands WHERE id = $1", [brandId]))[0]?.mail_from ?? null;
    await tx.query("UPDATE brands SET mail_from = $2 WHERE id = $1", [brandId, v || null]);
    await audit(tx, brandId, { type: "platform", id: masterId }, { entity: "brand", entityId: brandId, action: "set_mail_from", field: "mail_from", oldValue: old, newValue: v || null });
    return v || null;
  });
}
