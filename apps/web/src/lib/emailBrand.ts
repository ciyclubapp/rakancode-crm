// Who an email is from: the partner brand (white label: no Rakancode anywhere) or Rakancode itself.
import { headers } from "next/headers";
import { hostBrand } from "./hostBrand";
import { withBrand, lookForHost } from "@rakancode/core";
import { database } from "./db";

export interface EmailBrand { name: string; logoUrl: string | null; accent: string; footer: string; fromName: string; /** The brand sending, for its own sending address (brands.mail_from). */ brandId?: string }

export const RAKANCODE_EMAIL: EmailBrand = {
  name: "Rakancode", logoUrl: null, accent: "#0F766E", fromName: "Rakancode",
  footer: "Rakancode Technologies is a brand of Scope IT Education (M) Sdn. Bhd. (Co No. 201601015644 (1186575-K)).",
};

/** The address this request came in on, e.g. https://crm.ciyclub.app. */
export async function requestOrigin(): Promise<string | null> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!host) return null;
  return `${host.startsWith("localhost") || host.endsWith(".localhost:3000") || host.endsWith(".localhost") ? "http" : "https"}://${host}`;
}

export function partnerEmailBrand(b: { name: string; logoPath: string | null; accentColor: string | null; brandId?: string }, origin: string | null): EmailBrand {
  return {
    brandId: b.brandId,
    name: b.name, fromName: b.name, accent: b.accentColor ?? "#0F766E",
    logoUrl: b.logoPath && origin ? `${origin}${b.logoPath}` : null,
    footer: `You received this email from ${b.name}.`,
  };
}

/** For emails sent from pages before sign-in: the brand of this web address, else Rakancode. */
export async function emailBrandForHost(): Promise<EmailBrand> {
  const look = await hostBrand();
  return look ? partnerEmailBrand({ name: look.name, logoPath: look.logo, accentColor: look.accentColor, brandId: look.brandId }, await requestOrigin()) : RAKANCODE_EMAIL;
}

/** The email look for a brand's own address (e.g. https://crm.ciyclub.app), without a request: Rakancode's for its own addresses. */
export async function emailBrandForOrigin(origin: string): Promise<EmailBrand> {
  const host = new URL(origin).host;
  const look = await withBrand(database(), {}, (tx) => lookForHost(tx, host)).catch(() => null);
  return look ? partnerEmailBrand({ name: look.name, logoPath: look.logo, accentColor: look.accentColor, brandId: look.brandId }, origin) : RAKANCODE_EMAIL;
}
