import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createHmac } from "node:crypto";
import { makeDb, closeDbs } from "./db";
import {
  withBrand, createBrand, loadAccess, connectNumber, changePackage, prepareSend, markSent, listConversations, openConversation,
  addLinkedNumber, brandAddLinkedNumber, brandLinkedNumber, invite, acceptInvitation, handleGatewayEvents, linkedAlertsDue, linkAlertRecipients, verifyGatewaySignature, gatewayClient, linkedNumberAction,
  ChannelError, type Database,
} from "../src";

let db: Database;
let masterId: string;
let brand: Awaited<ReturnType<typeof createBrand>>;
let linked: string;
const TODAY = new Date().toISOString().slice(0, 10);
afterAll(closeDbs);

const owner = () => ({ brandId: brand.brandId, userId: brand.ownerId });
const access = () => withBrand(db, owner(), async (tx) => (await loadAccess(tx, brand.brandId, brand.ownerId, TODAY))!);
const ev = (e: Record<string, unknown>) => handleGatewayEvents(db, [{ account_id: linked, at: new Date().toISOString(), ...e } as never]);

beforeAll(async () => {
  db = await makeDb();
  brand = await createBrand(db, { owner: { email: "owner@linked.test", name: "Linked Owner" }, brand: { name: "Linked Co", slug: "linked-co", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
  masterId = crypto.randomUUID();
  await withBrand(db, { userId: masterId }, async (tx) => {
    await tx.query("SELECT set_config('app.platform', 'master', true)");
    await tx.query("INSERT INTO users (id, email, name, platform_role) VALUES ($1, 'admin@linked.test', 'Platform Admin', 'master')", [masterId]);
  });
}, 120_000);

describe("adding a number to link by QR", () => {
  it("needs the Business package or above", async () => {
    await expect(addLinkedNumber(db, masterId, brand.brandId, { displayName: "Licensing", phone: "+60 10-810 6870" }, "Add licensing number"))
      .rejects.toThrow(/Business package/);
    await changePackage(db, masterId, brand.brandId, "business", "Testing linked numbers");
  });

  it("refuses the never-link list and numbers on the official API", async () => {
    await expect(addLinkedNumber(db, masterId, brand.brandId, { displayName: "Verified", phone: "+60 11-5665 2055" }, "Try the verified number"))
      .rejects.toThrow(/never be linked/);
    await connectNumber(db, masterId, brand.brandId, { displayName: "Official", phone: "+60 12-000 1111", phoneNumberId: "77770001", wabaId: "88880001" }, "Official number");
    await expect(addLinkedNumber(db, masterId, brand.brandId, { displayName: "Same", phone: "+60 12-000 1111" }, "Same number"))
      .rejects.toThrow(/official Cloud API/);
  });

  it("adds it unlinked, audited; the database itself refuses a never-link number", async () => {
    linked = await addLinkedNumber(db, masterId, brand.brandId, { displayName: "Licensing", phone: "+60 10-810 6870" }, "Add licensing number");
    const row = await withBrand(db, owner(), (tx) => tx.query<{ kind: string; link_state: string; phone_number_id: string | null }>("SELECT kind, link_state, phone_number_id FROM channel_accounts WHERE id = $1", [linked]));
    expect(row[0]).toEqual({ kind: "whatsapp_linked", link_state: "unlinked", phone_number_id: null });
    await expect(addLinkedNumber(db, masterId, brand.brandId, { displayName: "Again", phone: "60108106870" }, "Again")).rejects.toThrow(/already added/);
    await expect(withBrand(db, { userId: masterId }, async (tx) => {
      await tx.query("SELECT set_config('app.platform', 'master', true)");
      await tx.query("INSERT INTO channel_accounts (brand_id, kind, display_name, phone) VALUES ($1, 'whatsapp_linked', 'x', '601156652055')", [brand.brandId]);
    })).rejects.toThrow(/never be linked/);
  });

  it("brand staff can't change the number itself, only the gateway's state reports land", async () => {
    await expect(withBrand(db, owner(), (tx) => tx.query("UPDATE channel_accounts SET phone = '60100000000' WHERE id = $1", [linked]))).rejects.toThrow(/allowed to manage WhatsApp numbers/);
  });
});

describe("reports from the gateway", () => {
  it("records the connection state; a new contact becomes a lead; repeats are harmless", async () => {
    expect((await ev({ kind: "connection", state: "connected" })).applied).toBe(1);
    const r = await ev({ kind: "message", message_id: "3EB0AAA1", direction: "in", phone: "60123456789", push_name: "Puan Aini", type: "text", text: "Hi, I saw your ad about the licence" });
    expect(r).toMatchObject({ applied: 1, skipped: 0 });
    expect((await ev({ kind: "message", message_id: "3EB0AAA1", direction: "in", phone: "60123456789", type: "text", text: "dup" })).skipped).toBe(1);
    const a = await access();
    const convs = await withBrand(db, owner(), (tx) => listConversations(tx, a, ["MY"]));
    expect(convs[0]).toMatchObject({ contact_name: "Puan Aini", number_kind: "whatsapp_linked", lead_name: "Puan Aini" });
  });

  it("linked numbers have no 24-hour window and no templates; sending needs a connection", async () => {
    const a = await access();
    const conv = (await withBrand(db, owner(), (tx) => listConversations(tx, a, ["MY"])))[0]!;
    const opened = await withBrand(db, owner(), (tx) => openConversation(tx, a, ["MY"], conv.id));
    expect(opened).toMatchObject({ linked: true, windowOpen: true });
    await withBrand(db, owner(), (tx) => tx.query("UPDATE conversations SET last_inbound_at = now() - interval '3 days' WHERE id = $1", [conv.id]));
    const p = await withBrand(db, owner(), (tx) => prepareSend(tx, a, ["MY"], conv.id, { kind: "text", body: "Hello Puan Aini" }));
    expect(p).toMatchObject({ kind: "whatsapp_linked", channelAccountId: linked, to: "60123456789", phoneNumberId: null });
    await withBrand(db, owner(), (tx) => markSent(tx, brand.brandId, p.messageId, "3EB0BBB2"));
    await expect(withBrand(db, owner(), (tx) => prepareSend(tx, a, ["MY"], conv.id, { kind: "template", name: "hello", language: "en", params: [], preview: "x" })))
      .rejects.toThrow(/Templates are for official numbers/);
    // Receipts move the ticks forward.
    expect((await ev({ kind: "receipt", message_ids: ["3EB0BBB2"], status: "read" })).applied).toBe(1);
    const st = await withBrand(db, owner(), (tx) => tx.query<{ status: string }>("SELECT status FROM messages WHERE id = $1", [p.messageId]));
    expect(st[0]!.status).toBe("read");
    // A reply typed on the phone itself shows in the thread.
    expect((await ev({ kind: "message", message_id: "3EB0CCC3", direction: "out", phone: "60123456789", type: "text", text: "Typed on the phone" })).applied).toBe(1);
    const thread = await withBrand(db, owner(), (tx) => openConversation(tx, a, ["MY"], conv.id));
    expect(thread!.messages.at(-1)).toMatchObject({ direction: "out", body: "Typed on the phone", sender: null });
    // Not connected: refused before anything is recorded.
    await ev({ kind: "connection", state: "disconnected", detail: "reconnecting" });
    await expect(withBrand(db, owner(), (tx) => prepareSend(tx, a, ["MY"], conv.id, { kind: "text", body: "x" }))).rejects.toThrow(ChannelError);
  });

  it("logged out alerts at once (once); a long disconnection alerts after 10 minutes", async () => {
    const first = await ev({ kind: "connection", state: "logged_out", detail: "the phone unlinked this device" });
    expect(first.alerts).toEqual([expect.objectContaining({ accountId: linked, state: "logged_out", phone: "60108106870", displayName: "Licensing" })]);
    expect((await ev({ kind: "connection", state: "logged_out" })).alerts).toHaveLength(0);
    await ev({ kind: "connection", state: "connected" });
    await ev({ kind: "connection", state: "disconnected", at: new Date(Date.now() - 11 * 60_000).toISOString() });
    const due = await linkedAlertsDue(db);
    expect(due).toEqual([expect.objectContaining({ accountId: linked, state: "disconnected" })]);
    expect(await linkedAlertsDue(db)).toHaveLength(0);
    const to = await linkAlertRecipients(db, brand.brandId);
    expect(to.map((t) => t.email).sort()).toEqual(["admin@linked.test", "owner@linked.test"]);
  });

  it("unknown numbers and bad reports are skipped", async () => {
    const r = await handleGatewayEvents(db, [
      { kind: "message", account_id: crypto.randomUUID(), message_id: "x", phone: "601", direction: "in" },
      { kind: "connection", account_id: linked, state: "exploded" },
      { kind: "message", account_id: "not-a-uuid" },
    ] as never);
    expect(r).toMatchObject({ applied: 0, skipped: 3 });
  });

  it("Master Admin link/unlink actions are logged and refuse never-link numbers", async () => {
    let called = false;
    await linkedNumberAction(db, masterId, brand.brandId, linked, "link", "Scan for licensing", async (row) => { called = row.phone === "60108106870"; });
    expect(called).toBe(true);
    const log = await withBrand(db, { userId: masterId }, async (tx) => {
      await tx.query("SELECT set_config('app.platform', 'master', true)");
      return tx.query<{ reason: string }>("SELECT reason FROM platform_access_log WHERE brand_id = $1 ORDER BY at DESC LIMIT 1", [brand.brandId]);
    });
    expect(log[0]!.reason).toBe("Scan for licensing");
  });
});

describe("the brand manages its own numbers (Settings)", () => {
  it("the owner adds a number to link; someone without the permission can't; the database refuses without the check", async () => {
    const a = await access();
    const id = await withBrand(db, owner(), (tx) => brandAddLinkedNumber(tx, a, { displayName: "Parents", phone: "+60 10-302 9630" }));
    const row = await withBrand(db, owner(), (tx) => brandLinkedNumber(tx, a, id, "link"));
    expect(row).toMatchObject({ phone: "60103029630", link_state: "unlinked" });
    const log = await withBrand(db, owner(), (tx) => tx.query<{ action: string }>("SELECT action FROM audit_log WHERE entity_id = $1 ORDER BY at", [id]));
    expect(log.map((l) => l.action)).toEqual(["add_linked", "link"]);
    // The never-link number and a number another brand holds are refused here too.
    await expect(withBrand(db, owner(), (tx) => brandAddLinkedNumber(tx, a, { displayName: "V", phone: "+60 11-5665 2055" }))).rejects.toThrow(/never be linked/);
    await expect(withBrand(db, owner(), (tx) => brandAddLinkedNumber(tx, a, { displayName: "X", phone: "+60 10-302 9630" }))).rejects.toThrow(/already added/);
    // Without the app's check, the database itself refuses.
    await expect(withBrand(db, owner(), (tx) => tx.query("INSERT INTO channel_accounts (brand_id, kind, display_name, phone) VALUES ($1, 'whatsapp_linked', 'x', '60100000001')", [brand.brandId])))
      .rejects.toThrow(/allowed to manage WhatsApp numbers/);
    // Sales staff don't have "Manage WhatsApp numbers".
    const { token } = await withBrand(db, owner(), (tx) => invite(tx, brand.brandId, { fullName: "Sam Sales", email: "sam@linked.test", mobile: "0123000009", mobileCallingCode: "60", roles: [{ role: "sales", scopeType: "brand" }] }, a));
    const sam = crypto.randomUUID();
    await withBrand(db, { userId: sam }, (tx) => tx.query("INSERT INTO users (id, email, name) VALUES ($1, 'sam@linked.test', 'Sam')", [sam]));
    await withBrand(db, { brandId: brand.brandId, userId: sam }, (tx) => acceptInvitation(tx, token, { id: sam, email: "sam@linked.test" }, { fullName: "Sam Sales", mobile: "0123000009", mobileCallingCode: "60" }));
    const sa = await withBrand(db, { brandId: brand.brandId, userId: sam }, async (tx) => (await loadAccess(tx, brand.brandId, sam, TODAY))!);
    await expect(withBrand(db, { brandId: brand.brandId, userId: sam }, (tx) => brandAddLinkedNumber(tx, sa, { displayName: "S", phone: "+60 10-000 0002" }))).rejects.toThrow(/can't manage/);
    await expect(withBrand(db, { brandId: brand.brandId, userId: sam }, (tx) => brandLinkedNumber(tx, sa, id, "link"))).rejects.toThrow(/can't manage/);
  });
});

describe("talking to the gateway", () => {
  it("checks the gateway's signature exactly like the Go code makes it", async () => {
    const secret = "s".repeat(40);
    const body = JSON.stringify({ events: [] });
    const good = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
    expect(await verifyGatewaySignature(secret, body, good)).toBe(true);
    expect(await verifyGatewaySignature(secret, body + " ", good)).toBe(false);
    expect(await verifyGatewaySignature(secret, body, null)).toBe(false);
    expect(await verifyGatewaySignature("short", body, good)).toBe(false);
  });

  it("the client sends the key, and turns gateway errors into readable ones", async () => {
    const seen: { path: string; key: string | null; body: string | null }[] = [];
    const g = gatewayClient(async (path, init) => {
      seen.push({ path, key: new Headers(init?.headers).get("x-gateway-key"), body: (init?.body as string) ?? null });
      if (path.endsWith("/send")) return Response.json({ error: "this number is not connected right now; the message was not sent" }, { status: 409 });
      if (path.endsWith("/link")) return Response.json({ account_id: "a", phone: "60108106870", state: "pairing", qr: "2@x" });
      return Response.json({ error: "unknown number" }, { status: 404 });
    }, "k".repeat(40));
    expect(await g.link("a", "60108106870", "qr")).toMatchObject({ qr: "2@x" });
    expect(await g.view("a")).toBeNull();
    await expect(g.send("a", "60123456789", "hi")).rejects.toThrow(/not connected right now/);
    expect(seen[0]).toEqual({ path: "/links/a/link", key: "k".repeat(40), body: JSON.stringify({ phone: "60108106870", method: "qr" }) });
  });
});
