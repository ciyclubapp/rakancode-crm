// Reports from the WhatsApp gateway (numbers linked by QR, decision 0009): messages, receipts and
// connection changes, in batches, signed with GATEWAY_SECRET. Unsigned or wrongly signed calls are refused.
// The gateway keeps a report until it gets a 2xx, so a repeat is harmless (message ids are unique).
import { handleGatewayEvents, verifyGatewaySignature, type GatewayEvent } from "@rakancode/core";
import { database } from "@/lib/db";
import { appEnv } from "@/lib/env";
import { sendLinkAlerts } from "@/lib/linkAlerts";
import { autopilotAfter } from "@/lib/autopilot";

const MAX_BYTES = 2 * 1024 * 1024;

export async function POST(req: Request) {
  const env = appEnv();
  const raw = await req.text();
  if (raw.length > MAX_BYTES) return new Response("Too large", { status: 413 });
  if (!(await verifyGatewaySignature(env.GATEWAY_SECRET ?? "", raw, req.headers.get("x-rakancode-signature")))) {
    return new Response("Bad signature", { status: 401 });
  }
  let events: GatewayEvent[];
  try {
    const j = JSON.parse(raw) as { events?: unknown };
    if (!Array.isArray(j.events)) throw new Error("no events");
    events = j.events as GatewayEvent[];
  } catch { return new Response("Bad JSON", { status: 400 }); }
  try {
    const r = await handleGatewayEvents(database(), events);
    if (r.alerts.length) await sendLinkAlerts(r.alerts);
    autopilotAfter(r.inbound);
    return Response.json({ ok: true, applied: r.applied, skipped: r.skipped });
  } catch (e) {
    // A 500 makes the gateway try again later, which is what we want for a database hiccup.
    console.error("gateway events failed", e instanceof Error ? e.message : String(e));
    return new Response("Error", { status: 500 });
  }
}
