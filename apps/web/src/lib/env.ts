// Where configuration comes from: Cloudflare bindings in the Worker, process.env when running `next dev`.
import { getCloudflareContext } from "@opennextjs/cloudflare";

export interface AppEnv {
  ENVIRONMENT: string;
  APP_URL: string;
  /** Other addresses this deployment answers on, comma separated. */
  TRUSTED_ORIGINS?: string;
  BETTER_AUTH_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Cloudflare Email Service binding (send_email in wrangler.jsonc). */
  EMAIL?: { send(message: Record<string, unknown>): Promise<{ messageId: string }> };
  /** "cloudflare" (default when EMAIL is bound) or "sendgrid" (the backup). */
  MAIL_PROVIDER?: string;
  SENDGRID_API_KEY?: string;
  MAIL_FROM?: string;
  /** Brands' own sending addresses this deployment's EMAIL binding allows (comma-separated). */
  MAIL_FROM_ALLOWED?: string;
  MAIL_FROM_NAME?: string;
  /** WhatsApp Cloud API: a system user token, the Meta app secret (checks webhook signatures) and the
   *  verify token typed into Meta's webhook settings. All three are secrets entered by a person. */
  WHATSAPP_TOKEN?: string;
  WHATSAPP_APP_SECRET?: string;
  WHATSAPP_VERIFY_TOKEN?: string;
  /** "Connect WhatsApp" (Meta Embedded Signup, decision 0009): the Rakancode CRM Meta app's ID and the
   *  Embedded Signup configuration ID (both public settings), and WHATSAPP_TOKEN_KEY (secret, entered by a
   *  person) that seals each brand's business token before it is stored. The code exchange uses
   *  WHATSAPP_APP_SECRET, which is this same app's secret. */
  META_APP_ID?: string;
  WHATSAPP_ES_CONFIG_ID?: string;
  WHATSAPP_TOKEN_KEY?: string;
  /** Meta Instant Forms (decision 0012): the Facebook Login for Business configuration that asks a Page
   *  admin for the Pages and the leads permission (public). Page tokens are sealed with WHATSAPP_TOKEN_KEY;
   *  the webhook is signed with WHATSAPP_APP_SECRET (the same Meta app) and verified with WHATSAPP_VERIFY_TOKEN. */
  META_LEADS_CONFIG_ID?: string;
  /** Graph API version, e.g. v27.0. */
  WHATSAPP_GRAPH_VERSION?: string;
  /** Mika's AI model: the Anthropic API key is a secret entered by a person. AI_MODEL and AI_BASE_URL
   *  (e.g. a Cloudflare AI Gateway address) are optional settings. */
  ANTHROPIC_API_KEY?: string;
  AI_MODEL?: string;
  AI_BASE_URL?: string;
  /** WhatsApp numbers linked by QR (decision 0009). GATEWAY_SECRET (secret, entered by a person) guards
   *  the gateway's API and signs its reports; GATEWAY_DATABASE_URL (secret) is passed to the container.
   *  WHATSAPP_GATEWAY is the container's Durable Object binding; GATEWAY_URL is for local tests only. */
  GATEWAY_SECRET?: string;
  GATEWAY_DATABASE_URL?: string;
  GATEWAY_URL?: string;
  NEVER_LINK?: string;
  WHATSAPP_GATEWAY?: { getByName(name: string): { fetch(req: Request): Promise<Response> } };
  HYPERDRIVE?: { connectionString: string };
  DATABASE_URL?: string;
}

export function appEnv(): AppEnv {
  // In `next dev` the Cloudflare context exists too (wrangler vars only), so local process.env fills the gaps.
  let cf: Partial<AppEnv> = {};
  try { cf = getCloudflareContext().env as unknown as Partial<AppEnv>; } catch { /* plain Node */ }
  return { ...(process.env as unknown as AppEnv), ...cf };
}

export function databaseUrl(env = appEnv()): string {
  const url = env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL;
  if (!url) throw new Error("No database: bind HYPERDRIVE or set DATABASE_URL");
  return url;
}
