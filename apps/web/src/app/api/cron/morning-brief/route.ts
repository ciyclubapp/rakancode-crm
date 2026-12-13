// Mika's 8:30 morning briefs. Started only by this Worker's own cron trigger (worker.ts), which passes a
// one-off token kept in memory; any request from outside is refused. Locally (ENVIRONMENT=local) it can be
// started by hand for testing, with ?at= to pretend a time.
import { withBrand, runMorningBriefs, type BriefDelivery } from "@rakancode/core";
import { database } from "@/lib/db";
import { appEnv } from "@/lib/env";
import { sendMail } from "@/lib/mail";
import { morningBriefEmail } from "@/lib/emails";
import { partnerEmailBrand, RAKANCODE_EMAIL } from "@/lib/emailBrand";
import { brandImageUrl } from "@rakancode/core/accent";

export async function POST(req: Request): Promise<Response> {
  const env = appEnv();
  const token = (globalThis as { __rcCronToken?: string }).__rcCronToken;
  const fromCron = !!token && req.headers.get("x-rc-cron") === token;
  const local = env.ENVIRONMENT === "local";
  if (!fromCron && !local) return new Response("Not found", { status: 404 });
  const atParam = local ? new URL(req.url).searchParams.get("at") : null;
  const at = atParam ? new Date(atParam) : new Date();
  if (Number.isNaN(at.getTime())) return new Response("Bad time", { status: 400 });

  const db = database();
  const staging = /staging/.test(env.APP_URL ?? "");
  const report = await runMorningBriefs(db, at, async (d: BriefDelivery) => {
    // The brand's own look and web address (white label), read as the person the brief is for.
    const look = (await withBrand(db, { brandId: d.brandId }, (tx) => tx.query<{ features: string[]; logo_v: string | null; accent_color: string | null; host: string | null }>(
      `SELECT p.features, left(md5(b.logo), 10) AS logo_v, b.accent_color,
              (SELECT host FROM brand_web_addresses w WHERE w.brand_id = b.id ORDER BY (host LIKE '%staging%') = $2 DESC, host LIMIT 1) AS host
         FROM brands b JOIN packages p ON p.id = b.package_id WHERE b.id = $1`, [d.brandId, staging])))[0];
    const ownAddress = look?.host && look.features.includes("own_web_address") ? look.host : null;
    const origin = ownAddress ? `${ownAddress.endsWith(".localhost") ? "http" : "https"}://${ownAddress}${ownAddress.endsWith(".localhost") ? ":3000" : ""}` : env.APP_URL;
    const brand = look?.features.includes("own_branding")
      ? partnerEmailBrand({ name: d.brandName, logoPath: brandImageUrl(d.brandId, "logo", look.logo_v), accentColor: look.accent_color }, origin)
      : RAKANCODE_EMAIL;
    const e = morningBriefEmail(brand, d.brandName, d.name, d.day, d.brief, origin);
    await sendMail({ to: d.email, toName: d.name, subject: e.subject, html: e.html, text: e.text, category: "morning-brief", fromName: brand.fromName });
  });
  return Response.json(report);
}
