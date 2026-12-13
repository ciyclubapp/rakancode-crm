// Meta's WhatsApp webhook: https://<crm address>/api/whatsapp/webhook
// GET  — Meta checks the address once, with the verify token we gave it.
// POST — messages and delivery statuses, signed with the app secret. Unsigned or wrongly signed calls are refused.
// Meta resends anything that doesn't get a 200 quickly, so a repeated message is harmless (its id is unique).
import { handleWebhook, parseWebhook, verifySignature } from "@rakancode/core";
import { autopilotAfter } from "@/lib/autopilot";
import { database } from "@/lib/db";
import { appEnv } from "@/lib/env";

const MAX_BYTES = 1024 * 1024;

export async function GET(req: Request) {
  const env = appEnv();
  const u = new URL(req.url);
  const token = u.searchParams.get("hub.verify_token");
  if (u.searchParams.get("hub.mode") === "subscribe" && env.WHATSAPP_VERIFY_TOKEN && token === env.WHATSAPP_VERIFY_TOKEN) {
    return new Response(u.searchParams.get("hub.challenge") ?? "", { status: 200, headers: { "content-type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

export async function POST(req: Request) {
  const env = appEnv();
  const raw = await req.text();
  if (raw.length > MAX_BYTES) return new Response("Too large", { status: 413 });
  if (!(await verifySignature(env.WHATSAPP_APP_SECRET ?? "", raw, req.headers.get("x-hub-signature-256")))) {
    return new Response("Bad signature", { status: 401 });
  }
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return new Response("Bad JSON", { status: 400 }); }
  try {
    const r = await handleWebhook(database(), parseWebhook(payload));
    autopilotAfter(r.inbound);
    if (r.skipped) console.warn("whatsapp webhook: skipped items for unknown numbers or messages", r);
    return Response.json({ ok: true });
  } catch (e) {
    // A 500 makes Meta retry later, which is what we want for a database hiccup.
    console.error("whatsapp webhook failed", e instanceof Error ? e.message : String(e));
    return new Response("Error", { status: 500 });
  }
}
