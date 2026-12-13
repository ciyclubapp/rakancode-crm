// The Worker's entry: OpenNext's Next.js handler, plus the cron trigger (see "triggers" in wrangler.jsonc).
// Each hour at :30 the cron calls the morning-brief route inside this same Worker, never over the network.
// It proves itself with a one-off random token kept in memory here, so no secret is needed and nobody
// outside can start the run.
// @ts-expect-error: built by `opennextjs-cloudflare build` before deploy.
import handler from "./.open-next/worker.js";

// @ts-expect-error: built by `opennextjs-cloudflare build` before deploy.
export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from "./.open-next/worker.js";

interface Ctx { waitUntil(p: Promise<unknown>): void }

export default {
  fetch: handler.fetch,
  async scheduled(_controller: unknown, env: { APP_URL: string }, ctx: Ctx) {
    const token = crypto.randomUUID();
    (globalThis as { __rcCronToken?: string }).__rcCronToken = token;
    const req = new Request(new URL("/api/cron/morning-brief", env.APP_URL), { method: "POST", headers: { "x-rc-cron": token } });
    ctx.waitUntil((handler.fetch(req, env, ctx) as Promise<Response>).then(async (res) => {
      console.log("morning brief run", res.status, (await res.text()).slice(0, 300));
    }).finally(() => { delete (globalThis as { __rcCronToken?: string }).__rcCronToken; }));
  },
};
