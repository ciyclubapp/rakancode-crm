// Meta Instant Forms for this deployment (decision 0012): the server-side config and the public settings
// the "Connect Facebook Pages" button needs. The app secret and the sealing key never go to the browser.
import { GRAPH_VERSION, processLeadEvent, type MetaLeadsConfig, type RecordedLeadEvent } from "@rakancode/core";
import { appEnv } from "./env";
import { database } from "./db";

/** Server side; null when this deployment isn't set up for Instant Forms. */
export function metaLeadsConfig(): MetaLeadsConfig | null {
  const env = appEnv();
  if (!env.META_APP_ID || !env.WHATSAPP_APP_SECRET || !env.WHATSAPP_TOKEN_KEY) return null;
  return {
    appId: env.META_APP_ID, appSecret: env.WHATSAPP_APP_SECRET, tokenKey: env.WHATSAPP_TOKEN_KEY,
    graphVersion: env.WHATSAPP_GRAPH_VERSION || GRAPH_VERSION,
    // A fake Meta for local browser tests only; ignored on staging and live.
    base: env.ENVIRONMENT === "local" && process.env.WHATSAPP_API_BASE ? process.env.WHATSAPP_API_BASE : undefined,
  };
}

/** What the button needs in the browser (public values only), or null. */
export function metaLeadsSettings(): { appId: string; configId: string; graphVersion: string } | null {
  const env = appEnv();
  if (!metaLeadsConfig() || !env.META_LEADS_CONFIG_ID) return null;
  return { appId: env.META_APP_ID!, configId: env.META_LEADS_CONFIG_ID, graphVersion: env.WHATSAPP_GRAPH_VERSION || GRAPH_VERSION };
}

/** Fetches recorded leads one by one; a failure stays queued for the cron. */
export async function processLeadEvents(events: RecordedLeadEvent[]): Promise<number> {
  const cfg = metaLeadsConfig();
  if (!cfg) return 0;
  let made = 0;
  for (const e of events) {
    try { if (await processLeadEvent(database(), e.brandId, e.eventId, cfg)) made++; }
    catch (err) { console.error("instant form lead failed", e.eventId, err instanceof Error ? err.message : String(err)); }
  }
  return made;
}
