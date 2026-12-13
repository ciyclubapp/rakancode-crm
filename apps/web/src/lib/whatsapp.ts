// The Cloud API client for this deployment, built from its secrets.
import { WhatsAppApi, GRAPH_VERSION, withBrand, wabaTokenSealed, open } from "@rakancode/core";
import { appEnv } from "./env";
import { database } from "./db";

function base(): string | undefined {
  // A fake Meta for local browser tests only; ignored on staging and live.
  const env = appEnv();
  return env.ENVIRONMENT === "local" && process.env.WHATSAPP_API_BASE ? process.env.WHATSAPP_API_BASE : undefined;
}

/** The server-wide token (numbers connected from the Master Admin console). */
export function whatsappApi(): WhatsAppApi | null {
  const env = appEnv();
  if (!env.WHATSAPP_TOKEN) return null;
  return new WhatsAppApi(env.WHATSAPP_TOKEN, env.WHATSAPP_GRAPH_VERSION || GRAPH_VERSION, fetch, base());
}

/**
 * The client for one of a brand's WhatsApp Business Accounts: the brand's own business token when it
 * connected the number with "Connect WhatsApp", otherwise the server-wide token.
 */
export async function whatsappApiFor(brandId: string, wabaId: string | null): Promise<WhatsAppApi | null> {
  const env = appEnv();
  const sealed = await withBrand(database(), { brandId }, (tx) => wabaTokenSealed(tx, brandId, wabaId));
  if (!sealed) return whatsappApi();
  if (!env.WHATSAPP_TOKEN_KEY) return null;
  const token = await open(env.WHATSAPP_TOKEN_KEY, sealed, `waba:${wabaId}`);
  return new WhatsAppApi(token, env.WHATSAPP_GRAPH_VERSION || GRAPH_VERSION, fetch, base());
}

/** What the "Connect WhatsApp" button needs in the browser (public values only), or null when not set up. */
export function embeddedSignupSettings(): { appId: string; configId: string; graphVersion: string } | null {
  const env = appEnv();
  if (!env.META_APP_ID || !env.WHATSAPP_ES_CONFIG_ID || !env.WHATSAPP_TOKEN_KEY || !env.WHATSAPP_APP_SECRET) return null;
  return { appId: env.META_APP_ID, configId: env.WHATSAPP_ES_CONFIG_ID, graphVersion: env.WHATSAPP_GRAPH_VERSION || GRAPH_VERSION };
}
