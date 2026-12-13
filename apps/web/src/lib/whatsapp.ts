// The Cloud API client for this deployment, built from its secrets.
import { WhatsAppApi, GRAPH_VERSION } from "@rakancode/core";
import { appEnv } from "./env";

export function whatsappApi(): WhatsAppApi | null {
  const env = appEnv();
  if (!env.WHATSAPP_TOKEN) return null;
  // A fake Meta for local browser tests only; ignored on staging and live.
  const base = env.ENVIRONMENT === "local" && process.env.WHATSAPP_API_BASE ? process.env.WHATSAPP_API_BASE : undefined;
  return new WhatsAppApi(env.WHATSAPP_TOKEN, env.WHATSAPP_GRAPH_VERSION || GRAPH_VERSION, fetch, base);
}
