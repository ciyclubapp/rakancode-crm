// Talking to Meta's WhatsApp Cloud API (Graph API). No database here; `fetch` can be swapped in tests.
export const GRAPH_VERSION = "v27.0";

export class MetaError extends Error {
  constructor(message: string, public code?: number, public status?: number) { super(message); }
}

type Fetch = typeof fetch;

export interface MetaTemplate { name: string; language: string; category: string; status: string; body: string; params: number }

export class WhatsAppApi {
  constructor(private token: string, private version = GRAPH_VERSION, private f: Fetch = fetch, private base = "https://graph.facebook.com") {
    if (!token) throw new MetaError("WhatsApp is not set up (no access token).");
  }

  private async call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const res = await this.f(`${this.base}/${this.version}/${path}`, {
      method,
      headers: { authorization: `Bearer ${this.token}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number; error_data?: { details?: string } } } & T;
    if (!res.ok || data.error) {
      const e = data.error ?? {};
      throw new MetaError(friendly(e.code, e.error_data?.details ?? e.message ?? `Meta answered ${res.status}`), e.code, res.status);
    }
    return data;
  }

  async sendText(phoneNumberId: string, to: Recipient, body: string): Promise<string> {
    const r = await this.call<{ messages: { id: string }[] }>("POST", `${phoneNumberId}/messages`, {
      messaging_product: "whatsapp", recipient_type: "individual", ...address(to), type: "text", text: { preview_url: false, body },
    });
    return r.messages[0]!.id;
  }

  async sendTemplate(phoneNumberId: string, to: Recipient, name: string, language: string, params: string[]): Promise<string> {
    const template: Record<string, unknown> = { name, language: { code: language } };
    if (params.length) template.components = [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }];
    const r = await this.call<{ messages: { id: string }[] }>("POST", `${phoneNumberId}/messages`, {
      messaging_product: "whatsapp", recipient_type: "individual", ...address(to), type: "template", template,
    });
    return r.messages[0]!.id;
  }

  /** Approved templates of a WhatsApp Business Account, with their body text and number of {{n}} fields. */
  async listTemplates(wabaId: string): Promise<MetaTemplate[]> {
    const r = await this.call<{ data: { name: string; language: string; status: string; category: string; components?: { type: string; text?: string }[] }[] }>(
      "GET", `${wabaId}/message_templates?status=APPROVED&fields=name,language,status,category,components&limit=100`);
    return r.data.map((t) => {
      const body = t.components?.find((c) => c.type === "BODY")?.text ?? "";
      const params = new Set(body.match(/\{\{\s*\d+\s*\}\}/g) ?? []).size;
      return { name: t.name, language: t.language, category: t.category, status: t.status, body, params };
    });
  }
}

/** A phone number (digits with country code), or a person known only by their WhatsApp user ID. */
export type Recipient = string | { phone?: string | null; userId?: string | null };

/** Meta takes the phone number as "to" and a user ID as "recipient"; we send one, never both. */
function address(r: Recipient): { to: string } | { recipient: string } {
  if (typeof r === "string") return { to: r };
  if (r.phone) return { to: r.phone };
  if (r.userId) return { recipient: r.userId };
  throw new MetaError("No WhatsApp number or user ID to send to.");
}

/** Plain words for the errors people will actually meet. */
function friendly(code: number | undefined, detail: string): string {
  switch (code) {
    case 131047: return "More than 24 hours since their last message: send an approved template.";
    case 131026: return "This number can't receive WhatsApp messages (not on WhatsApp, or an old app).";
    case 131030: return "The test number can only message approved recipients. Add this number in Meta first.";
    case 132001: return "That template doesn't exist or isn't approved in this language.";
    case 132000: return "The template's fields don't match: check the values.";
    case 190: return "The WhatsApp access token has expired or is wrong.";
    case 131056: return "Too many messages to this person too quickly. Try again in a moment.";
    default: return detail;
  }
}

/** Checks Meta's X-Hub-Signature-256 header against the raw request body, using the app secret. */
export async function verifySignature(appSecret: string, rawBody: string, header: string | null): Promise<boolean> {
  if (!appSecret || !header?.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  const expected = Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
  const given = header.slice(7).toLowerCase();
  if (given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

export interface WebhookMessage { phoneNumberId: string; waMessageId: string; from: string; userId: string | null; username: string | null; profileName: string | null; at: Date; type: string; body: string; payload: unknown }
export interface WebhookStatus { phoneNumberId: string; waMessageId: string; status: string; at: Date; error: string | null }

export interface WebhookUserIdChange { phoneNumberId: string; previous: string; current: string }

/** Reads Meta's webhook into the messages and delivery statuses it carries. Unknown parts are ignored. */
export function parseWebhook(payload: unknown): { messages: WebhookMessage[]; statuses: WebhookStatus[] } {
  const out = { messages: [] as WebhookMessage[], statuses: [] as WebhookStatus[], userIdChanges: [] as WebhookUserIdChange[] };
  const p = payload as { object?: string; entry?: { changes?: { field?: string; value?: Record<string, unknown> }[] }[] };
  if (p?.object !== "whatsapp_business_account") return out;
  for (const entry of p.entry ?? []) for (const change of entry.changes ?? []) {
    if (change.field !== "messages" || !change.value) continue;
    const v = change.value as {
      metadata?: { phone_number_id?: string };
      contacts?: { wa_id?: string; user_id?: string; profile?: { name?: string; username?: string } }[];
      messages?: Record<string, unknown>[];
      statuses?: { id?: string; status?: string; timestamp?: string; errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[] }[];
    };
    const phoneNumberId = v.metadata?.phone_number_id;
    if (!phoneNumberId) continue;
    for (const m of v.messages ?? []) {
      // With WhatsApp usernames, "from" (the phone) can be missing; "from_user_id" (the business-scoped ID) is always there.
      const from = typeof m.from === "string" ? m.from : "";
      const fromUserId = typeof m.from_user_id === "string" ? m.from_user_id : null;
      const type = String(m.type ?? "unknown");
      if (type === "system") {
        const sys = m.system as { type?: string; user_id?: string; previous_user_id?: string } | undefined;
        if (sys?.type === "user_changed_user_id" && sys.user_id && sys.previous_user_id) {
          out.userIdChanges.push({ phoneNumberId, previous: sys.previous_user_id, current: sys.user_id });
        }
        continue;
      }
      const contact = v.contacts?.find((c) => (fromUserId && c.user_id === fromUserId) || (from && c.wa_id === from)) ?? v.contacts?.[0];
      out.messages.push({
        phoneNumberId, waMessageId: String(m.id), from: from || contact?.wa_id || "", userId: fromUserId ?? contact?.user_id ?? null,
        username: contact?.profile?.username ?? null, profileName: contact?.profile?.name ?? null,
        at: new Date(Number(m.timestamp ?? Date.now() / 1000) * 1000), type, body: bodyOf(m, type), payload: m,
      });
    }
    for (const s of v.statuses ?? []) {
      const err = s.errors?.[0];
      out.statuses.push({
        phoneNumberId, waMessageId: String(s.id), status: String(s.status),
        at: new Date(Number(s.timestamp ?? Date.now() / 1000) * 1000),
        error: err ? friendly(err.code, err.error_data?.details ?? err.message ?? err.title ?? "Failed") : null,
      });
    }
  }
  return out;
}

function bodyOf(m: Record<string, unknown>, type: string): string {
  const get = (k: string, f: string) => ((m[k] as Record<string, unknown> | undefined)?.[f] as string | undefined) ?? "";
  switch (type) {
    case "text": return get("text", "body");
    case "image": case "video": case "document": return get(type, "caption");
    case "button": return get("button", "text");
    case "interactive": {
      const i = m.interactive as { button_reply?: { title?: string }; list_reply?: { title?: string } } | undefined;
      return i?.button_reply?.title ?? i?.list_reply?.title ?? "";
    }
    case "location": {
      const l = m.location as { name?: string; address?: string; latitude?: number; longitude?: number } | undefined;
      return [l?.name, l?.address, l?.latitude !== undefined ? `${l.latitude}, ${l.longitude}` : ""].filter(Boolean).join(" · ");
    }
    case "reaction": return get("reaction", "emoji");
    default: return "";
  }
}
