// The brand's own look and web address for emails sent outside a request (crons, background work):
// white label when the package has own branding, else Rakancode's.
import { withBrand } from "@rakancode/core";
import { brandImageUrl } from "@rakancode/core/accent";
import { database } from "./db";
import { appEnv } from "./env";
import { partnerEmailBrand, RAKANCODE_EMAIL, type EmailBrand } from "./emailBrand";

export async function brandMail(brandId: string): Promise<{ brand: EmailBrand; origin: string; brandName: string }> {
  const env = appEnv();
  const staging = /staging/.test(env.APP_URL ?? "");
  const look = (await withBrand(database(), { brandId }, (tx) => tx.query<{ name: string; features: string[]; logo_v: string | null; accent_color: string | null; host: string | null }>(
    `SELECT b.name, p.features, left(md5(b.logo), 10) AS logo_v, b.accent_color,
            (SELECT host FROM brand_web_addresses w WHERE w.brand_id = b.id ORDER BY (host LIKE '%staging%') = $2 DESC, host LIMIT 1) AS host
       FROM brands b JOIN packages p ON p.id = b.package_id WHERE b.id = $1`, [brandId, staging])))[0];
  const ownAddress = look?.host && look.features.includes("own_web_address") ? look.host : null;
  const origin = ownAddress ? `${ownAddress.endsWith(".localhost") ? "http" : "https"}://${ownAddress}${ownAddress.endsWith(".localhost") ? ":3000" : ""}` : env.APP_URL;
  const brand = look?.features.includes("own_branding")
    ? partnerEmailBrand({ name: look.name, logoPath: brandImageUrl(brandId, "logo", look.logo_v), accentColor: look.accent_color, brandId }, origin)
    : RAKANCODE_EMAIL;
  return { brand, origin, brandName: look?.name ?? "" };
}
