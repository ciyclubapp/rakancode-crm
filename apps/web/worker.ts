// The Worker's entry: OpenNext's Next.js handler, the cron triggers (see "triggers" in wrangler.jsonc) and
// the WhatsApp gateway container (decision 0009).
// Cron jobs call routes inside this same Worker, never over the network. Each call proves itself with a
// one-off random token kept in memory here, so no secret is needed and nobody outside can start a job.
// @ts-expect-error: built by `opennextjs-cloudflare build` before deploy.
import handler from "./.open-next/worker.js";
import { Container } from "@cloudflare/containers";

// @ts-expect-error: built by `opennextjs-cloudflare build` before deploy.
export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from "./.open-next/worker.js";

interface Ctx { waitUntil(p: Promise<unknown>): void }
interface Env { APP_URL: string; GATEWAY_SECRET?: string; GATEWAY_DATABASE_URL?: string; NEVER_LINK?: string; WHATSAPP_GATEWAY?: { getByName(n: string): { fetch(r: Request): Promise<Response> } } }

/**
 * The WhatsApp gateway (Go, gateway/): one always-on instance named "main" holds every number linked by
 * QR. Its secrets come from Worker secrets entered by a person; they are passed to the container only.
 */
export class WhatsAppGateway extends Container<Env> {
  defaultPort = 8080;
  sleepAfter = "1h";
  enableInternet = true;
  constructor(ctx: ConstructorParameters<typeof Container<Env>>[0], env: Env) {
    super(ctx, env);
    this.envVars = {
      GATEWAY_DATABASE_URL: env.GATEWAY_DATABASE_URL ?? "",
      GATEWAY_SECRET: env.GATEWAY_SECRET ?? "",
      CALLBACK_URL: new URL("/api/gateway/events", env.APP_URL).toString(),
      NEVER_LINK: env.NEVER_LINK ?? "",
    };
  }
  // Never sleep: the numbers must stay connected. Not stopping here renews the activity timer.
  override async onActivityExpired(): Promise<void> {}
  override onError(error: unknown): void {
    console.error("whatsapp gateway container error", error instanceof Error ? error.message : String(error));
  }
}

function internal(env: Env, ctx: Ctx, path: string, label: string) {
  const token = crypto.randomUUID();
  const tokens = ((globalThis as { __rcCronTokens?: Set<string> }).__rcCronTokens ??= new Set());
  tokens.add(token);
  const req = new Request(new URL(path, env.APP_URL), { method: "POST", headers: { "x-rc-cron": token } });
  ctx.waitUntil((handler.fetch(req, env, ctx) as Promise<Response>).then(async (res) => {
    console.log(label, res.status, (await res.text()).slice(0, 300));
  }).finally(() => tokens.delete(token)));
}

export default {
  fetch: handler.fetch,
  async scheduled(controller: { cron: string }, env: Env, ctx: Ctx) {
    // Every minute: branch hand-offs whose clock ran out move on (decision 0010).
    if (controller.cron === "* * * * *") {
      internal(env, ctx, "/api/cron/handoffs", "hand-off timer");
      // Instant Form leads whose fetch failed, or that waited for a pipeline (decision 0012).
      internal(env, ctx, "/api/cron/meta-leads", "instant form retries");
      // Mika's first message to new form leads, her reminders and KIV (decision 0013).
      internal(env, ctx, "/api/cron/followups", "first contact");
      return;
    }
    if (controller.cron === "30 * * * *") {
      internal(env, ctx, "/api/cron/morning-brief", "morning brief run");
      return;
    }
    // Every 5 minutes: wake the gateway if Cloudflare restarted it, and alert HQ about numbers down 10+ minutes.
    if (env.WHATSAPP_GATEWAY && env.GATEWAY_SECRET && env.GATEWAY_DATABASE_URL) {
      ctx.waitUntil(env.WHATSAPP_GATEWAY.getByName("main").fetch(new Request("http://gateway/ping"))
        .then((r) => { if (!r.ok) console.warn("gateway ping", r.status); })
        .catch((e) => console.error("gateway ping failed", e instanceof Error ? e.message : String(e))));
    }
    internal(env, ctx, "/api/cron/gateway-watch", "gateway watch");
  },
};
