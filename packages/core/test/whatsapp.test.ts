import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { makeDb, closeDbs } from "./db";
import {
  withBrand, createBrand, loadAccess, connectNumber, recordInbound, recordStatus, prepareSend, markSent, markFailed, listConversations,
  openConversation, startConversation, moveStage, invite, acceptInvitation, windowOpen, verifySignature, parseWebhook, WhatsAppApi, MetaError,
  ChannelError, type Database,
} from "../src";

let db: Database;
let masterId: string;
let brand: Awaited<ReturnType<typeof createBrand>>;
let other: Awaited<ReturnType<typeof createBrand>>;
let acct: string;
const TODAY = new Date().toISOString().slice(0, 10);
afterAll(closeDbs);

const asOwner = <T,>(fn: Parameters<typeof withBrand<T>>[2]) => withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, fn);
const access = (brandId: string, userId: string) => withBrand(db, { brandId, userId }, async (tx) => (await loadAccess(tx, brandId, userId, TODAY))!);
const inbound = (id: string, from: string, body: string, name = "Aisyah", at = new Date()) =>
  withBrand(db, { brandId: brand.brandId }, (tx) => recordInbound(tx, brand.brandId, acct, { waMessageId: id, from, profileName: name, at, type: "text", body, payload: { id } }));

beforeAll(async () => {
  db = await makeDb();
  brand = await createBrand(db, { owner: { email: "owner@wa.test", name: "WA Owner" }, brand: { name: "WA Co", slug: "wa-co", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
  other = await createBrand(db, { owner: { email: "owner@other.test", name: "Other" }, brand: { name: "Other Co", slug: "other-co", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
  masterId = crypto.randomUUID();
  await withBrand(db, { userId: masterId }, async (tx) => {
    await tx.query("SELECT set_config('app.platform', 'master', true)");
    await tx.query("INSERT INTO users (id, email, name, platform_role) VALUES ($1, 'admin@rakancode.test', 'Admin', 'master')", [masterId]);
  });
  acct = await connectNumber(db, masterId, brand.brandId, { displayName: "Test number", phone: "+1 555 632 5629", phoneNumberId: "1453420137859040", wabaId: "1336332621952412" }, "Connect test number");
});

describe("connecting numbers", () => {
  it("Starter allows one number; brand staff can't connect numbers without the permission", async () => {
    await expect(connectNumber(db, masterId, brand.brandId, { displayName: "Second", phone: "+60 12 000 0000", phoneNumberId: "99999999", wabaId: "88888888" }, "Second number"))
      .rejects.toThrow(/allows 1 chat number/);
    await expect(asOwner((tx) => tx.query("INSERT INTO channel_accounts (brand_id, kind, display_name, phone, phone_number_id, waba_id) VALUES ($1, 'whatsapp_cloud', 'x', '60123456789', '1', '2')", [brand.brandId])))
      .rejects.toThrow(/allowed to manage WhatsApp numbers/);
  });
});

describe("incoming messages", () => {
  it("a new contact becomes a lead with a conversation; Meta resending the same message changes nothing", async () => {
    const r = await inbound("wamid.1", "60123456789", "Hi, interested in classes");
    expect(r.duplicate).toBe(false);
    expect(r.leadId).toBeTruthy();
    const again = await inbound("wamid.1", "60123456789", "Hi, interested in classes");
    expect(again.duplicate).toBe(true);
    await inbound("wamid.2", "60123456789", "For my son, 8 years old");
    const a = await access(brand.brandId, brand.ownerId);
    const list = await asOwner((tx) => listConversations(tx, a, ["MY"]));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ contact_phone: "60123456789", lead_name: "Aisyah", unread: 2, last_preview: "For my son, 8 years old" });
    const lead = await asOwner((tx) => tx.query<{ phone: string; fields: Record<string, unknown> }>("SELECT phone, fields FROM leads WHERE id = $1", [r.leadId]));
    expect(lead[0]).toMatchObject({ phone: "60123456789", fields: { enquiry: "Hi, interested in classes" } });
    const t = await asOwner((tx) => openConversation(tx, a, ["MY"], list[0]!.id));
    expect(t!.messages.map((m) => m.body)).toEqual(["Hi, interested in classes", "For my son, 8 years old"]);
    expect(t!.windowOpen).toBe(true);
    const after = await asOwner((tx) => listConversations(tx, a, ["MY"]));
    expect(after[0]!.unread).toBe(0);
  });

  it("a contact who already filled in a form joins that lead; a closed lead gets a new one", async () => {
    const first = await inbound("wamid.3", "60123456789", "Still there?");
    const leads = await asOwner((tx) => tx.query<{ id: string }>("SELECT id FROM leads WHERE phone = '60123456789'"));
    expect(leads).toHaveLength(1);
    await asOwner((tx) => moveStage(tx, brand.brandId, first.leadId ?? leads[0]!.id, "won", { type: "user", id: brand.ownerId }));
    const later = await inbound("wamid.4", "60123456789", "Asking for my second child");
    expect(later.leadId).not.toBe(leads[0]!.id);
    expect((await asOwner((tx) => tx.query("SELECT id FROM leads WHERE phone = '60123456789'"))).length).toBe(2);
  });
});

describe("sending", () => {
  it("free text only inside 24 hours; templates any time; statuses only move forward", async () => {
    const a = await access(brand.brandId, brand.ownerId);
    const conv = (await asOwner((tx) => listConversations(tx, a, ["MY"])))[0]!;
    const p = await asOwner((tx) => prepareSend(tx, a, ["MY"], conv.id, { kind: "text", body: "Hello! Yes we have classes on Saturday." }));
    expect(p).toMatchObject({ to: "60123456789", phoneNumberId: "1453420137859040" });
    await asOwner((tx) => markSent(tx, brand.brandId, p.messageId, "wamid.out1"));
    await withBrand(db, { brandId: brand.brandId }, (tx) => recordStatus(tx, brand.brandId, { waMessageId: "wamid.out1", status: "read", at: new Date() }));
    expect(await withBrand(db, { brandId: brand.brandId }, (tx) => recordStatus(tx, brand.brandId, { waMessageId: "wamid.out1", status: "delivered", at: new Date() }))).toBe(false);
    const st = await asOwner((tx) => tx.query<{ status: string }>("SELECT status FROM messages WHERE wa_message_id = 'wamid.out1'"));
    expect(st[0]!.status).toBe("read");

    // Older contact: window closed.
    await inbound("wamid.old", "60199990000", "Hello", "Old Contact", new Date(Date.now() - 30 * 3600_000));
    const old = (await asOwner((tx) => listConversations(tx, a, ["MY"]))).find((c) => c.contact_phone === "60199990000")!;
    await expect(asOwner((tx) => prepareSend(tx, a, ["MY"], old.id, { kind: "text", body: "Hi" }))).rejects.toThrow(/24 hours/);
    const t = await asOwner((tx) => prepareSend(tx, a, ["MY"], old.id, { kind: "template", name: "rakancode_account_ready", language: "en", params: ["Old"], preview: "Your account is ready" }));
    await asOwner((tx) => markFailed(tx, brand.brandId, t.messageId, "That template doesn't exist or isn't approved in this language."));
    const failed = await asOwner((tx) => tx.query<{ status: string; error: string }>("SELECT status, error FROM messages WHERE id = $1", [t.messageId]));
    expect(failed[0]).toMatchObject({ status: "failed" });
  });

  it("start a conversation from a lead with a template", async () => {
    const a = await access(brand.brandId, brand.ownerId);
    const leadId = await asOwner(async (tx) => {
      const p = (await tx.query<{ id: string; stage: string }>("SELECT p.id, (SELECT id FROM stages WHERE pipeline_id = p.id ORDER BY position LIMIT 1) AS stage FROM pipelines p LIMIT 1"))[0]!;
      const id = crypto.randomUUID();
      await tx.query("INSERT INTO leads (id, brand_id, pipeline_id, stage_id, country_code, name, phone) VALUES ($1, $2, $3, $4, 'MY', 'Form Lead', '60177778888')", [id, brand.brandId, p.id, p.stage]);
      return id;
    });
    const convId = await asOwner((tx) => startConversation(tx, a, ["MY"], leadId, acct));
    await expect(asOwner((tx) => prepareSend(tx, a, ["MY"], convId, { kind: "text", body: "Hi" }))).rejects.toThrow(ChannelError);
    const p = await asOwner((tx) => prepareSend(tx, a, ["MY"], convId, { kind: "template", name: "hello_world", language: "en_US", params: [], preview: "Hello World" }));
    expect(p.to).toBe("60177778888");
  });

  it("a Sales person sees every conversation in their pipeline; another brand sees none", async () => {
    const { token } = await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, async (tx) =>
      invite(tx, brand.brandId, { fullName: "Sara Sales", email: "sara@wa.test", mobile: "0123000000", mobileCallingCode: "60", roles: [{ role: "sales", scopeType: "brand" }] }, (await loadAccess(tx, brand.brandId, brand.ownerId, TODAY))!));
    const sara = crypto.randomUUID();
    await withBrand(db, { userId: sara }, (tx) => tx.query("INSERT INTO users (id, email, name) VALUES ($1, 'sara@wa.test', 'Sara')", [sara]));
    await withBrand(db, { brandId: brand.brandId, userId: sara }, (tx) => acceptInvitation(tx, token, { id: sara, email: "sara@wa.test" }, { fullName: "Sara Sales", mobile: "0123000000", mobileCallingCode: "60" }));
    const sa = await access(brand.brandId, sara);
    const before = await withBrand(db, { brandId: brand.brandId, userId: sara }, (tx) => listConversations(tx, sa, ["MY"]));
    const oacc = await access(brand.brandId, brand.ownerId);
    const ownerSees = await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => listConversations(tx, oacc, ["MY"]));
    expect(before).toHaveLength(ownerSees.length);          // brand-wide Sales: every MY conversation, not only her own
    await inbound("wamid.sara", "60166660000", "New person", "New Person");   // routed to Sara (the only Sales, least busy)
    const mine = await withBrand(db, { brandId: brand.brandId, userId: sara }, (tx) => listConversations(tx, sa, ["MY"]));
    expect(mine.map((c) => c.contact_phone)).toContain("60166660000");
    expect(mine).toHaveLength(before.length + 1);
    const oa = await access(other.brandId, other.ownerId);
    expect(await withBrand(db, { brandId: other.brandId, userId: other.ownerId }, (tx) => listConversations(tx, oa, ["MY"]))).toHaveLength(0);
  });

  it("the window helper", () => {
    expect(windowOpen(new Date(Date.now() - 23 * 3600_000))).toBe(true);
    expect(windowOpen(new Date(Date.now() - 25 * 3600_000))).toBe(false);
    expect(windowOpen(null)).toBe(false);
  });
});

describe("Meta API", () => {
  it("checks Meta's signature", async () => {
    const body = '{"object":"whatsapp_business_account"}';
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("app-secret"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body))), (b) => b.toString(16).padStart(2, "0")).join("");
    expect(await verifySignature("app-secret", body, `sha256=${sig}`)).toBe(true);
    expect(await verifySignature("app-secret", body + " ", `sha256=${sig}`)).toBe(false);
    expect(await verifySignature("other-secret", body, `sha256=${sig}`)).toBe(false);
    expect(await verifySignature("app-secret", body, null)).toBe(false);
  });

  it("reads messages and statuses from Meta's webhook", () => {
    const r = parseWebhook({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: {
      metadata: { phone_number_id: "1453420137859040" }, contacts: [{ wa_id: "60123456789", profile: { name: "Aisyah" } }],
      messages: [{ from: "60123456789", id: "wamid.A", timestamp: "1765600000", type: "text", text: { body: "Hello" } },
                 { from: "60123456789", id: "wamid.B", timestamp: "1765600001", type: "image", image: { caption: "My son's work" } }],
      statuses: [{ id: "wamid.X", status: "failed", timestamp: "1765600002", errors: [{ code: 131047, title: "Re-engagement message" }] }],
    } }] }] });
    expect(r.messages.map((m) => [m.waMessageId, m.profileName, m.type, m.body])).toEqual([["wamid.A", "Aisyah", "text", "Hello"], ["wamid.B", "Aisyah", "image", "My son's work"]]);
    expect(r.statuses[0]).toMatchObject({ waMessageId: "wamid.X", status: "failed", error: "More than 24 hours since their last message: send an approved template." });
    expect(parseWebhook({ object: "page" })).toEqual({ messages: [], statuses: [], userIdChanges: [] });
  });

  it("sends the request Meta expects and turns errors into plain words", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const ok = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify({ messages: [{ id: "wamid.sent" }] })); }) as typeof fetch;
    const api = new WhatsAppApi("token-123", "v27.0", ok);
    expect(await api.sendTemplate("1453420137859040", "60123456789", "rakancode_account_ready", "en", ["Aisyah"])).toBe("wamid.sent");
    expect(calls[0]!.url).toBe("https://graph.facebook.com/v27.0/1453420137859040/messages");
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe("Bearer token-123");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ messaging_product: "whatsapp", recipient_type: "individual", to: "60123456789", type: "template",
      template: { name: "rakancode_account_ready", language: { code: "en" }, components: [{ type: "body", parameters: [{ type: "text", text: "Aisyah" }] }] } });
    const bad = (async () => new Response(JSON.stringify({ error: { message: "(#131030) Recipient phone number not in allowed list", code: 131030 } }), { status: 400 })) as typeof fetch;
    await expect(new WhatsAppApi("t", "v27.0", bad).sendText("1", "60123456789", "hi")).rejects.toThrow(/approved recipients/);
    await expect(new WhatsAppApi("t", "v27.0", bad).sendText("1", "60123456789", "hi")).rejects.toBeInstanceOf(MetaError);
  });
});

describe("webhook end to end", () => {
  it("a webhook lands in the right brand; unknown numbers are ignored; statuses find their message", async () => {
    const { handleWebhook } = await import("../src");
    const hook = (pnid: string, msgs: unknown[], statuses: unknown[] = []) => parseWebhook({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: {
      metadata: { phone_number_id: pnid }, contacts: [{ wa_id: "60155550000", profile: { name: "Webhook Person" } }], messages: msgs, statuses } }] }] });
    const r = await handleWebhook(db, hook("1453420137859040", [{ from: "60155550000", id: "wamid.hook1", timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "From the webhook" } }]));
    expect(r).toMatchObject({ messages: 1, statuses: 0, skipped: 0 });
    expect(r.inbound).toHaveLength(1);
    expect(await handleWebhook(db, hook("1453420137859040", [{ from: "60155550000", id: "wamid.hook1", timestamp: "1", type: "text", text: { body: "again" } }]))).toMatchObject({ messages: 0, statuses: 0, skipped: 0, inbound: [] });
    expect((await handleWebhook(db, hook("000000000", [{ from: "60155550000", id: "wamid.other", timestamp: "1", type: "text", text: { body: "x" } }]))).skipped).toBe(1);
    expect((await handleWebhook(db, hook("1453420137859040", [], [{ id: "wamid.out1", status: "failed", timestamp: "1", errors: [{ code: 131026 }] }]))).statuses).toBe(1);
    const otherSees = await withBrand(db, { brandId: other.brandId, userId: other.ownerId }, (tx) => tx.query("SELECT 1 FROM messages"));
    expect(otherSees).toHaveLength(0);
  });
});

describe("WhatsApp usernames (business-scoped user IDs)", () => {
  const withUser = (id: string, msg: Partial<{ from: string; userId: string; username: string; name: string; body: string }>) =>
    withBrand(db, { brandId: brand.brandId }, (tx) => recordInbound(tx, brand.brandId, acct, {
      waMessageId: id, from: msg.from ?? "", userId: msg.userId ?? null, username: msg.username ?? null, profileName: msg.name ?? null,
      at: new Date(), type: "text", body: msg.body ?? "hello", payload: {} }));

  it("a person with a username and no visible number still becomes a lead and a conversation", async () => {
    const r = await withUser("wamid.u1", { userId: "MY.88812345678901234567", username: "aishah.mum", name: "Aishah" });
    expect(r.leadId).toBeTruthy();
    const lead = await asOwner((tx) => tx.query<{ phone: string | null; whatsapp_user_id: string; whatsapp_username: string; country_code: string }>(
      "SELECT phone, whatsapp_user_id, whatsapp_username, country_code FROM leads WHERE id = $1", [r.leadId]));
    expect(lead[0]).toMatchObject({ phone: null, whatsapp_user_id: "MY.88812345678901234567", whatsapp_username: "aishah.mum", country_code: "MY" });
    const a = await access(brand.brandId, brand.ownerId);
    const conv = (await asOwner((tx) => listConversations(tx, a, ["MY"], { search: "aishah.mum" })))[0]!;
    expect(conv).toMatchObject({ contact_phone: null, contact_username: "aishah.mum" });
    const p = await asOwner((tx) => prepareSend(tx, a, ["MY"], conv.id, { kind: "text", body: "Hi Aishah!" }));
    expect(p).toMatchObject({ to: null, recipient: "MY.88812345678901234567" });
  });

  it("the same person keeps one thread whether Meta shows their number or not", async () => {
    const first = await withUser("wamid.u2", { from: "60177001122", userId: "MY.99900011122233344455", name: "Ravi" });
    const hidden = await withUser("wamid.u3", { userId: "MY.99900011122233344455", username: "ravi_k", name: "Ravi" });
    expect(hidden.conversationId).toBe(first.conversationId);
    const c = await asOwner((tx) => tx.query<{ contact_phone: string; contact_username: string }>("SELECT contact_phone, contact_username FROM conversations WHERE id = $1", [first.conversationId]));
    expect(c[0]).toMatchObject({ contact_phone: "60177001122", contact_username: "ravi_k" });
    // We still know his number, so replies go to the number.
    const a = await access(brand.brandId, brand.ownerId);
    const p = await asOwner((tx) => prepareSend(tx, a, ["MY"], first.conversationId, { kind: "text", body: "Hi Ravi" }));
    expect(p).toMatchObject({ to: "60177001122", recipient: null });
  });

  it("a known phone conversation picks up the user ID when it first appears", async () => {
    const before = await inbound("wamid.u4", "60188002233", "Old style message", "Mei");
    const after = await withUser("wamid.u5", { from: "60188002233", userId: "MY.11122233344455566677", name: "Mei" });
    expect(after.conversationId).toBe(before.conversationId);
  });

  it("follows Meta when a person's user ID changes", async () => {
    const { handleWebhook } = await import("../src");
    const r = await handleWebhook(db, parseWebhook({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: {
      metadata: { phone_number_id: "1453420137859040" },
      messages: [{ id: "wamid.sys", timestamp: "1", type: "system", system: { type: "user_changed_user_id", user_id: "MY.20000000000000000001", previous_user_id: "MY.88812345678901234567", body: "changed" } }],
    } }] }] }));
    expect(r.skipped).toBe(0);
    const again = await withUser("wamid.u6", { userId: "MY.20000000000000000001", username: "aishah.mum" });
    const conv = await asOwner((tx) => tx.query<{ n: number }>("SELECT count(*)::int AS n FROM conversations WHERE contact_username = 'aishah.mum'"));
    expect(conv[0]!.n).toBe(1);
    expect(again.duplicate).toBe(false);
  });

  it("reads usernames from Meta's webhook and sends to a user ID as recipient", async () => {
    const r = parseWebhook({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: {
      metadata: { phone_number_id: "1" },
      contacts: [{ user_id: "US.13491208655302741918", profile: { name: "Sheena", username: "realsheenanelson" } }],
      messages: [{ from_user_id: "US.13491208655302741918", id: "wamid.X1", timestamp: "1", type: "text", text: { body: "Hi" } }],
    } }] }] });
    expect(r.messages[0]).toMatchObject({ from: "", userId: "US.13491208655302741918", username: "realsheenanelson", profileName: "Sheena" });
    const calls: string[] = [];
    const ok = (async (_u: string, init: RequestInit) => { calls.push(String(init.body)); return new Response(JSON.stringify({ messages: [{ id: "w" }] })); }) as typeof fetch;
    await new WhatsAppApi("t", "v27.0", ok).sendText("1", { phone: null, userId: "US.13491208655302741918" }, "hi");
    const body = JSON.parse(calls[0]!);
    expect(body.recipient).toBe("US.13491208655302741918");
    expect(body.to).toBeUndefined();
    await new WhatsAppApi("t", "v27.0", ok).sendText("1", { phone: "60123456789", userId: "MY.1" }, "hi");
    expect(JSON.parse(calls[1]!)).toMatchObject({ to: "60123456789" });
    expect(JSON.parse(calls[1]!).recipient).toBeUndefined();
  });
});
