// A brand's own look (white label): name, logo, colour and contact details. Changed by people with
// "settings.manage" (the owner always); every change is audited.
import type { Tx } from "./db";
import { audit, type Actor } from "./audit";
import { normalisePhone } from "./leads";
import { BRAND_FONTS, KEEP_IMAGE, type HeaderStyle } from "./accent";

export interface BrandLook {
  name: string; logo: string | null; accent_color: string | null;
  favicon: string | null; header_style: HeaderStyle; name_font: string | null; sign_in_heading: string | null; name_color: string | null;
  website: string | null; contact_email: string | null; contact_phone: string | null;
}

export class BrandLookError extends Error {}

export { DEFAULT_ACCENT } from "./accent";

export async function getBrandLook(tx: Tx, brandId: string): Promise<BrandLook | null> {
  return (await tx.query<BrandLook>(
    "SELECT name, logo, accent_color, favicon, header_style, name_font, sign_in_heading, name_color, website, contact_email, contact_phone FROM brands WHERE id = $1", [brandId]))[0] ?? null;
}

export interface BrandLookInput {
  name: string; logo: string | null; accentColor: string | null;
  favicon?: string | null; headerStyle?: string | null; nameFont?: string | null; signInHeading?: string | null; nameColor?: string | null;
  website: string | null; contactEmail: string | null; contactPhone: string | null; callingCode: string;
}

export async function updateBrandLook(tx: Tx, brandId: string, input: BrandLookInput, actor: Actor): Promise<void> {
  const name = input.name.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 80) throw new BrandLookError("The brand name needs 2 to 80 characters.");
  const before = await getBrandLook(tx, brandId);
  if (!before) throw new BrandLookError("Brand not found.");
  // "keep" means the image wasn't touched in the form (it isn't sent back, it can be large).
  const logo = input.logo === KEEP_IMAGE ? before.logo : input.logo?.trim() || null;
  if (logo && (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo) || logo.length > 300000)) {
    throw new BrandLookError("The logo must be a PNG, JPEG or WebP image under about 200 KB.");
  }
  const favicon = input.favicon === KEEP_IMAGE ? before.favicon : input.favicon?.trim() || null;
  if (favicon && (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(favicon) || favicon.length > 60000)) {
    throw new BrandLookError("The browser icon must be a small PNG image.");
  }
  const headerStyle = (input.headerStyle || "both") as HeaderStyle;
  if (!["both", "logo", "name"].includes(headerStyle)) throw new BrandLookError("Choose how the brand shows at the top.");
  if (headerStyle === "logo" && !logo) throw new BrandLookError("Upload a logo first, or show the brand name.");
  const font = input.nameFont?.trim() || null;
  if (font && !BRAND_FONTS.some((f) => f.name === font)) throw new BrandLookError("Choose one of the fonts in the list.");
  const heading = input.signInHeading?.trim().replace(/\s+/g, " ") || null;
  if (heading && (heading.length < 2 || heading.length > 80 || /[\u0000-\u001f\u007f]/.test(heading))) throw new BrandLookError("The sign-in heading needs 2 to 80 characters.");
  const nameColor = input.nameColor?.trim().toUpperCase() || null;
  if (nameColor && !/^#[0-9A-F]{6}$/.test(nameColor)) throw new BrandLookError("Choose a name colour like #0EA5E9.");
  const accent = input.accentColor?.trim().toUpperCase() || null;
  if (accent && !/^#[0-9A-F]{6}$/.test(accent)) throw new BrandLookError("Choose a colour like #0EA5E9.");
  let website = input.website?.trim() || null;
  if (website && !/^https?:\/\//i.test(website)) website = `https://${website}`;
  if (website) {
    try { const u = new URL(website); if (!u.hostname.includes(".")) throw new Error(); website = u.toString().replace(/\/$/, ""); }
    catch { throw new BrandLookError("Enter the website like ciyclub.com."); }
    if (website.length > 200) throw new BrandLookError("That website address is too long.");
  }
  const email = input.contactEmail?.trim().toLowerCase() || null;
  if (email && (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200)) throw new BrandLookError("Enter a valid contact email.");
  const phone = input.contactPhone?.trim() ? normalisePhone(input.contactPhone, input.callingCode) : null;
  if (input.contactPhone?.trim() && !phone) throw new BrandLookError("Enter the contact number with its country code.");

  const after: BrandLook = { name, logo, accent_color: accent, favicon, header_style: headerStyle, name_font: font, sign_in_heading: heading, name_color: nameColor, website, contact_email: email, contact_phone: phone };
  await tx.query(
    `UPDATE brands SET name = $2, logo = $3, accent_color = $4, website = $5, contact_email = $6, contact_phone = $7,
            favicon = $8, header_style = $9, name_font = $10, sign_in_heading = $11, name_color = $12 WHERE id = $1`,
    [brandId, name, logo, accent, website, email, phone, favicon, headerStyle, font, heading, nameColor]);
  // The audit shows what changed; the logo itself is summarised (it's a large image).
  const img = (v: string | null) => (v ? `image (${Math.round(v.length / 1366)} KB)` : null);
  const summary = (l: BrandLook) => ({ ...l, logo: img(l.logo), favicon: img(l.favicon) });
  const changed = (Object.keys(after) as (keyof BrandLook)[]).filter((k) => before[k] !== after[k]);
  if (changed.length) {
    await audit(tx, brandId, actor, { entity: "brand", entityId: brandId, action: "look", field: changed.join(","),
      oldValue: Object.fromEntries(changed.map((k) => [k, summary(before)[k]])), newValue: Object.fromEntries(changed.map((k) => [k, summary(after)[k]])) });
  }
}

export { accentPalette, BRAND_FONTS, fontHref, fontStyle, DEFAULT_SIGN_IN_HEADING, brandImageUrl, KEEP_IMAGE, type HeaderStyle } from "./accent";

/** A brand's logo or browser icon as an image file, for /api/brand/{id}/{kind}. Null if none. */
export async function brandImage(tx: Tx, brandId: string, kind: "logo" | "favicon"): Promise<{ type: string; bytes: Uint8Array<ArrayBuffer> } | null> {
  if (!/^[0-9a-f-]{36}$/.test(brandId)) return null;
  const v = (await tx.query<{ v: string | null }>("SELECT brand_image($1, $2) AS v", [brandId, kind]))[0]?.v;
  const m = v?.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  const bin = atob(m[2]!);
  const bytes = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { type: m[1]!, bytes };
}
