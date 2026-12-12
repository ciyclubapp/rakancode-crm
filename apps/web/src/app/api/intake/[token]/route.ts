// Website forms send leads here: POST https://<crm address>/api/intake/<secret token>
// The token names the brand and the source; nobody is signed in. Answers say only accepted or not.
import { withBrand, sourceForToken, intakeLead, IntakeRejected, flattenForm, mapForm } from "@rakancode/core";
import { database } from "@/lib/db";

const MAX_BYTES = 64 * 1024;
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type" };

function reply(status: number, body: Record<string, unknown>, html: boolean) {
  if (html) {
    const msg = status === 200 ? "Thank you. We have received your details and will be in touch soon." : "Sorry, we could not receive this form. Please try again later.";
    return new Response(`<!doctype html><meta name="viewport" content="width=device-width"><p style="font:16px system-ui;padding:24px">${msg}</p>`,
      { status, headers: { "content-type": "text/html; charset=utf-8", ...CORS } });
  }
  return Response.json(body, { status, headers: CORS });
}

async function readBody(req: Request): Promise<unknown> {
  const type = req.headers.get("content-type") ?? "";
  const text = await req.text();
  if (text.length > MAX_BYTES) throw new IntakeRejected("Form too large");
  if (type.includes("application/json")) return JSON.parse(text || "{}");
  if (type.includes("application/x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(text));
  if (type.includes("multipart/form-data")) {
    const form = await new Response(text, { headers: { "content-type": type } }).formData();
    const out: Record<string, string> = {};
    form.forEach((v, k) => { if (typeof v === "string") out[k] = v; });
    return out;
  }
  try { return JSON.parse(text); } catch { return Object.fromEntries(new URLSearchParams(text)); }
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const html = (req.headers.get("accept") ?? "").includes("text/html");
  const { token } = await ctx.params;
  const db = database();
  const source = await withBrand(db, {}, (tx) => sourceForToken(tx, token));
  if (!source) return reply(404, { ok: false, error: "Unknown link" }, html);

  let body: unknown;
  try { body = await readBody(req); } catch { return reply(400, { ok: false, error: "Could not read the form" }, html); }
  const m = mapForm(flattenForm(body));
  try {
    const r = await withBrand(db, { brandId: source.brandId }, (tx) => intakeLead(tx, source.brandId, {
      sourceId: source.sourceId, name: m.name, phone: m.phone, email: m.email, countryCode: m.countryCode, fields: m.fields,
    }, { type: "system", id: `source:${source.sourceId}` }));
    return reply(200, { ok: true, outcome: r.outcome }, html);
  } catch (e) {
    if (e instanceof IntakeRejected) return reply(422, { ok: false, error: e.message }, html);
    console.error("intake failed", { source: source.sourceId, error: e instanceof Error ? e.message : String(e) });
    return reply(500, { ok: false, error: "Could not save the form" }, html);
  }
}
