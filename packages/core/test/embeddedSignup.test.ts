import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { makeDb, closeDbs } from "./db";
import {
  withBrand, createBrand, loadAccess, changePackage, connectWithEmbeddedSignup, wabaTokenSealed, seal, open,
  ChannelError, MetaError, type Database, type SignupConfig,
} from "../src";

let db: Database;
let brand: Awaited<ReturnType<typeof createBrand>>;
let other: Awaited<ReturnType<typeof createBrand>>;
const TODAY = new Date().toISOString().slice(0, 10);
const KEY = "k".repeat(40);
afterAll(closeDbs);

const accessOf = (b: typeof brand, userId = b.ownerId) =>
  withBrand(db, { brandId: b.brandId, userId }, async (tx) => (await loadAccess(tx, b.brandId, userId, TODAY))!);

/** A stand-in for graph.facebook.com that records every call. */
function fakeMeta(opts: { phone?: string; registerFails?: boolean } = {}) {
  const calls: { method: string; path: string; auth: string | null; body: unknown }[] = [];
  const f = (async (url: string | URL, init?: RequestInit) => {
    const u = new URL(String(url));
    const path = u.pathname.replace(/^\/v[0-9.]+\//, "");
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ method: init?.method ?? "GET", path: path + u.search, auth: (init?.headers as Record<string, string>)?.authorization ?? null, body });
    const json = (status: number, b: unknown) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
    if (path === "oauth/access_token") {
      return u.searchParams.get("code") === "good-code" && u.searchParams.get("client_secret") === "app-secret"
        ? json(200, { access_token: "BUSINESS-TOKEN-1", token_type: "bearer" })
        : json(400, { error: { message: "Error validating verification code", code: 100 } });
    }
    if (/^[0-9]+$/.test(path)) return json(200, { id: path, display_phone_number: opts.phone ?? "+60 12-345 6789", verified_name: "CIY.Club Test" });
    if (path.endsWith("/subscribed_apps")) return json(200, { success: true });
    if (path.endsWith("/register")) return opts.registerFails ? json(400, { error: { message: "Two-step verification PIN mismatch", code: 133005 } }) : json(200, { success: true });
    return json(404, { error: { message: "unknown" } });
  }) as typeof fetch;
  const cfg: SignupConfig = { appId: "5173504279543369", appSecret: "app-secret", tokenKey: KEY, graphVersion: "v25.0", fetch: f, base: "https://graph.test" };
  return { calls, cfg };
}

beforeAll(async () => {
  db = await makeDb();
  brand = await createBrand(db, { owner: { email: "owner@es.test", name: "ES Owner" }, brand: { name: "ES Co", slug: "es-co", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
  other = await createBrand(db, { owner: { email: "owner@es2.test", name: "ES2 Owner" }, brand: { name: "ES2 Co", slug: "es2-co", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
  const masterId = crypto.randomUUID();
  await withBrand(db, { userId: masterId }, async (tx) => {
    await tx.query("SELECT set_config('app.platform', 'master', true)");
    await tx.query("INSERT INTO users (id, email, name, platform_role) VALUES ($1, 'admin@es.test', 'Platform Admin', 'master')", [masterId]);
  });
  await changePackage(db, masterId, brand.brandId, "business", "Testing Connect WhatsApp");
  await changePackage(db, masterId, other.brandId, "business", "Testing Connect WhatsApp");
}, 120_000);

describe("sealed secrets", () => {
  it("round-trips, and refuses another row's context or another key", async () => {
    const s = await seal(KEY, "BUSINESS-TOKEN-1", "waba:1");
    expect(s).not.toContain("BUSINESS-TOKEN");
    expect(await open(KEY, s, "waba:1")).toBe("BUSINESS-TOKEN-1");
    await expect(open(KEY, s, "waba:2")).rejects.toThrow(/Couldn't unlock/);
    await expect(open("x".repeat(40), s, "waba:1")).rejects.toThrow(/Couldn't unlock/);
    await expect(seal("short", "a", "b")).rejects.toThrow(/WHATSAPP_TOKEN_KEY/);
  });
});

describe("Connect WhatsApp (Embedded Signup)", () => {
  const result = { code: "good-code", wabaId: "900000001", phoneNumberId: "800000001", businessId: "700000001", event: "FINISH" };

  it("only people who may manage WhatsApp numbers can connect", async () => {
    const { calls, cfg } = fakeMeta();
    // Someone in the brand without "Manage WhatsApp numbers".
    const agent = { ...(await accessOf(brand)), isOwner: false, isSuperAdmin: false, grants: [] };
    await expect(connectWithEmbeddedSignup(db, agent as never, result, cfg)).rejects.toThrow(ChannelError);
    expect(calls).toHaveLength(0); // nothing sent to Meta
  });

  it("a bad code stores nothing", async () => {
    const { cfg } = fakeMeta();
    await expect(connectWithEmbeddedSignup(db, await accessOf(brand), { ...result, code: "stale" }, cfg)).rejects.toThrow(MetaError);
    const n = await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => tx.query<{ n: number }>("SELECT count(*)::int AS n FROM waba_tokens"));
    expect(n[0]!.n).toBe(0);
  });

  it("a failed register stores nothing", async () => {
    const { cfg } = fakeMeta({ registerFails: true });
    await expect(connectWithEmbeddedSignup(db, await accessOf(brand), result, cfg)).rejects.toThrow(/couldn't switch this number on/);
    const n = await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => tx.query<{ n: number }>("SELECT count(*)::int AS n FROM channel_accounts"));
    expect(n[0]!.n).toBe(0);
  });

  it("exchanges, subscribes, registers, then stores the token sealed and the number, audited", async () => {
    const { calls, cfg } = fakeMeta();
    const id = await connectWithEmbeddedSignup(db, await accessOf(brand), result, cfg);
    expect(calls.map((c) => `${c.method} ${c.path.split("?")[0]}`)).toEqual([
      "GET oauth/access_token", "GET 800000001", "POST 900000001/subscribed_apps", "POST 800000001/register",
    ]);
    expect(calls.slice(1).every((c) => c.auth === "Bearer BUSINESS-TOKEN-1")).toBe(true);
    const pin = (calls[3]!.body as { pin: string }).pin;
    expect(pin).toMatch(/^[0-9]{6}$/);

    const row = await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, async (tx) => ({
      acct: (await tx.query<Record<string, string>>("SELECT kind, phone, display_name, connected_via, pin_cipher FROM channel_accounts WHERE id = $1", [id]))[0]!,
      sealed: await wabaTokenSealed(tx, brand.brandId, "900000001"),
      audit: (await tx.query<{ action: string }>("SELECT action FROM audit_log WHERE entity = 'channel_account' AND entity_id = $1", [id])).map((a) => a.action),
    }));
    expect(row.acct).toMatchObject({ kind: "whatsapp_cloud", phone: "60123456789", display_name: "CIY.Club Test", connected_via: "embedded_signup" });
    expect(row.sealed).not.toContain("BUSINESS-TOKEN");
    expect(await open(KEY, row.sealed!, "waba:900000001")).toBe("BUSINESS-TOKEN-1");
    expect(await open(KEY, row.acct.pin_cipher!, "pin:800000001")).toBe(pin);
    expect(row.audit).toEqual(["connect"]);
  });

  it("the same number can't be connected twice, and another workspace can't take the WABA or see its token", async () => {
    const { cfg } = fakeMeta();
    await expect(connectWithEmbeddedSignup(db, await accessOf(brand), { ...result, phoneNumberId: "800000002" }, cfg)).rejects.toThrow(/already connected/);
    const { cfg: cfg2 } = fakeMeta({ phone: "+60 12-999 0000" });
    await expect(connectWithEmbeddedSignup(db, await accessOf(other), { ...result, phoneNumberId: "800000003" }, cfg2)).rejects.toThrow(/another workspace/);
    const seen = await withBrand(db, { brandId: other.brandId, userId: other.ownerId }, (tx) => wabaTokenSealed(tx, brand.brandId, "900000001"));
    expect(seen).toBeNull();
  });

  it("a coexistence number (stays on the WhatsApp Business app) isn't registered", async () => {
    const { calls, cfg } = fakeMeta({ phone: "+60 13-111 2222" });
    await connectWithEmbeddedSignup(db, await accessOf(other), { code: "good-code", wabaId: "900000009", phoneNumberId: "800000009", event: "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING" }, cfg);
    expect(calls.some((c) => c.path.endsWith("/register"))).toBe(false);
  });
});
