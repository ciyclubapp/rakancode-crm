// Meta's Page webhook for Instant Forms (decision 0012): https://<crm address>/api/meta/webhook
// GET  — Meta checks the address once, with the verify token we gave it (the same one as WhatsApp's).
// POST — "someone submitted a form": only the lead's id. Signed with the app secret; unsigned calls are
//        refused. We record it and answer at once, then fetch the answers after the reply. Meta resends
//        anything that doesn't get a 200, and a lead recorded twice is still one lead.
import { after } from "next/server";
import { parseLeadgenWebhook, recordLeadgen, verifySignature } from "@rakancode/core";
import { database } from "@/lib/db";
import { appEnv } from "@/lib/env";
import { processLeadEvents } from "@/lib/metaLeads";

const MAX_BYTES = 256 * 1024;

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
    const { queued, skipped } = await recordLeadgen(database(), parseLeadgenWebhook(payload));
    if (skipped) console.warn("meta webhook: leads for Pages not connected here", skipped);
    if (queued.length) after(() => processLeadEvents(queued));
    return Response.json({ ok: true });
  } catch (e) {
    // A 500 makes Meta retry later, which is what we want for a database hiccup.
    console.error("meta webhook failed", e instanceof Error ? e.message : String(e));
    return new Response("Error", { status: 500 });
  }
}
