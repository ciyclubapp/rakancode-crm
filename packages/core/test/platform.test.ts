import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { makeDb, closeDbs } from "./db";
import {
  withBrand, createBrand, listBrands, listPackages, listVisits, openBrand, changePackage, changeStatus, isMaster, brandPackage,
  addSource, intakeLead, IntakeRejected, type Database,
} from "../src";

let db: Database;
let masterId: string;
let shop: Awaited<ReturnType<typeof createBrand>>;
afterAll(closeDbs);

beforeAll(async () => {
  db = await makeDb();
  shop = await createBrand(db, { owner: { email: "owner@shop.test", name: "Shop Owner" },
    brand: { name: "Shop", slug: "shop", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
  masterId = crypto.randomUUID();
  await withBrand(db, { userId: masterId }, async (tx) => {
    await tx.query("SELECT set_config('app.platform', 'master', true)");
    await tx.query("INSERT INTO users (id, email, name, platform_role) VALUES ($1, 'admin@rakancode.test', 'Admin', 'master')", [masterId]);
  });
});

describe("Master Admin console", () => {
  it("only the Master Admin gets in", async () => {
    expect(await isMaster(db, masterId)).toBe(true);
    expect(await isMaster(db, shop.ownerId)).toBe(false);
    await expect(listBrands(db, shop.ownerId)).rejects.toThrow(/Master Admin/);
  });

  it("lists every brand with owner, package and counts, and the packages", async () => {
    const brands = await listBrands(db, masterId);
    const b = brands.find((x) => x.id === shop.brandId)!;
    expect(b).toMatchObject({ name: "Shop", package_id: "starter", status: "active", owner_email: "owner@shop.test", people: 1, leads: 0, countries: ["MY"] });
    const pk = await listPackages(db, masterId);
    expect(pk.map((p) => p.id)).toEqual(["starter", "business", "network", "global"]);
  });

  it("opening a brand needs a reason and is logged privately; the brand can't see the log", async () => {
    await expect(openBrand(db, masterId, shop.brandId, "")).rejects.toThrow(/reason/);
    const d = await openBrand(db, masterId, shop.brandId, "Customer asked for help with forms");
    expect(d.usage.users).toBe(1);
    expect(d.people[0]).toMatchObject({ email: "owner@shop.test", is_owner: true });
    const visits = await listVisits(db, masterId);
    expect(visits[0]).toMatchObject({ brand_name: "Shop", mode: "read", reason: "Customer asked for help with forms" });
    const seen = await withBrand(db, { brandId: shop.brandId, userId: shop.ownerId }, (tx) => tx.query("SELECT * FROM platform_access_log"));
    expect(seen).toHaveLength(0);
  });

  it("changing the package is logged, shows in the brand's own history, and reports limits it is over", async () => {
    await changePackage(db, masterId, shop.brandId, "global", "CIY.Club onboarding");
    expect((await withBrand(db, { brandId: shop.brandId, userId: shop.ownerId }, (tx) => brandPackage(tx, shop.brandId))).id).toBe("global");
    const history = await withBrand(db, { brandId: shop.brandId, userId: shop.ownerId },
      (tx) => tx.query<{ actor_type: string; action: string; new_value: unknown }>("SELECT actor_type, action, new_value FROM audit_log WHERE action = 'package'"));
    expect(history).toEqual([{ actor_type: "platform", action: "package", new_value: "global" }]);
    // Add pipelines on Global, then move back to Starter: still works, but over the pipeline limit.
    await withBrand(db, { brandId: shop.brandId, userId: shop.ownerId }, async (tx) => {
      const { addPipeline } = await import("../src");
      await addPipeline(tx, shop.brandId, "ciyclub_b2b", { type: "user", id: shop.ownerId });
    });
    const r = await changePackage(db, masterId, shop.brandId, "starter", "Trial ended");
    expect(r.over).toEqual(["pipelines: 2 of 1"]);
    expect((await listVisits(db, masterId)).slice(0, 2).map((v) => v.reason)).toEqual(["Trial ended", "CIY.Club onboarding"]);
  });

  it("a closed brand stops taking leads and disappears for its people; reopening brings it back", async () => {
    const src = await withBrand(db, { brandId: shop.brandId, userId: shop.ownerId },
      (tx) => addSource(tx, shop.brandId, { key: "web", name: "Web", kind: "form", pipelineKey: "leads" }, { type: "user", id: shop.ownerId }));
    await changeStatus(db, masterId, shop.brandId, "closed", "Account closed on request");
    await expect(withBrand(db, { brandId: shop.brandId }, (tx) => intakeLead(tx, shop.brandId, { sourceId: src, phone: "0123456789" }, { type: "system" })))
      .rejects.toThrow(IntakeRejected);
    await changeStatus(db, masterId, shop.brandId, "read_only", "Payment overdue");
    const r = await withBrand(db, { brandId: shop.brandId }, (tx) => intakeLead(tx, shop.brandId, { sourceId: src, phone: "0123456789" }, { type: "system" }));
    expect(r.outcome).toBe("created");   // read-only still takes leads
    await expect(withBrand(db, { brandId: shop.brandId, userId: shop.ownerId }, (tx) => tx.query("UPDATE brands SET status = 'active' WHERE id = $1", [shop.brandId])))
      .rejects.toThrow(/platform owner/);
  });
});

describe("email request limits", () => {
  it("allows 3 resets an hour per email and 10 per network address", async () => {
    const { allowEmailRequest } = await import("../src");
    const ask = (email: string, ip: string) => withBrand(db, {}, (tx) => allowEmailRequest(tx, "password_reset", email, ip));
    expect([await ask("a@x.test", "1.1.1.1"), await ask("A@x.test", "1.1.1.2"), await ask("a@x.test", "1.1.1.3"), await ask("a@x.test", "1.1.1.4")])
      .toEqual([true, true, true, false]);
    const fromOneIp = [];
    for (let i = 0; i < 11; i++) fromOneIp.push(await ask(`p${i}@x.test`, "9.9.9.9"));
    expect(fromOneIp.filter(Boolean)).toHaveLength(10);
    const stored = await withBrand(db, {}, (tx) => tx.query<{ email_hash: string }>("SELECT email_hash FROM email_requests LIMIT 1"));
    expect(stored[0]!.email_hash).not.toContain("@");
  });
});

describe("brand look (white label)", () => {
  it("saves name, logo, colour and contacts with checks, and audits the change", async () => {
    const { updateBrandLook, getBrandLook, BrandLookError, accentPalette, createBrand, withBrand } = await import("../src");
    const { makeDb } = await import("./db");
    const db = await makeDb();
    const b = await createBrand(db, { owner: { email: "look@x.test", name: "Look Owner" }, brand: { name: "Look Co", slug: "look-co", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
    const logo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const as = <T,>(fn: Parameters<typeof withBrand<T>>[2]) => withBrand(db, { brandId: b.brandId, userId: b.ownerId }, fn);
    await as((tx) => updateBrandLook(tx, b.brandId, { name: " CIY.Club  Test ", logo, accentColor: "#0ea5e9", website: "ciyclub.com", contactEmail: "HQ@ciyclub.com", contactPhone: "012-345 6789", callingCode: "60" }, { type: "user", id: b.ownerId }));
    const look = await as((tx) => getBrandLook(tx, b.brandId));
    expect(look).toEqual({ name: "CIY.Club Test", logo, accent_color: "#0EA5E9", favicon: null, header_style: "both", name_font: null, sign_in_heading: null, name_color: null, website: "https://ciyclub.com", contact_email: "hq@ciyclub.com", contact_phone: "60123456789" });
    const a = await as((tx) => tx.query<{ field: string; new_value: { logo: string } }>("SELECT field, new_value FROM audit_log WHERE entity = 'brand' AND action = 'look'"));
    expect(a[0]!.field).toContain("accent_color");
    expect(a[0]!.new_value.logo).toMatch(/^image \(/);
    await as((tx) => updateBrandLook(tx, b.brandId, { name: "CIY.Club", logo, favicon: logo, headerStyle: "logo", nameFont: "Baloo 2", signInHeading: "  Log masuk ke  Sistem CRM ", nameColor: "#0ea5e9", accentColor: null, website: null, contactEmail: null, contactPhone: null, callingCode: "60" }, { type: "user", id: b.ownerId }));
    expect(await as((tx) => getBrandLook(tx, b.brandId))).toMatchObject({ favicon: logo, header_style: "logo", name_font: "Baloo 2", sign_in_heading: "Log masuk ke Sistem CRM", name_color: "#0EA5E9" });
    for (const bad of [{ logo: "data:image/svg+xml;base64,PHN2Zz4=" }, { headerStyle: "logo", logo: null }, { nameFont: "Comic Sans" }, { signInHeading: "x".repeat(81) }, { nameColor: "blue" }, { favicon: "data:image/jpeg;base64,AAAA" }, { accentColor: "red" }, { name: "x" }, { contactEmail: "nope" }, { website: "not a site" }]) {
      await expect(as((tx) => updateBrandLook(tx, b.brandId, { name: "CIY.Club", logo: null, accentColor: null, website: null, contactEmail: null, contactPhone: null, callingCode: "60", ...bad }, { type: "user", id: b.ownerId })))
        .rejects.toBeInstanceOf(BrandLookError);
    }
    // The database refuses an SVG logo even if the check above were bypassed.
    await expect(as((tx) => tx.query("UPDATE brands SET logo = 'data:image/svg+xml;base64,PHN2Zz4=' WHERE id = $1", [b.brandId]))).rejects.toThrow();
    // Images are served as files; "keep" leaves them unchanged; nothing for a closed or unknown brand.
    const { brandImage, KEEP_IMAGE } = await import("../src");
    const img = await withBrand(db, {}, (tx) => brandImage(tx, b.brandId, "logo"));
    expect(img?.type).toBe("image/png");
    expect(img?.bytes.slice(1, 4)).toEqual(new Uint8Array([80, 78, 71]));    // "PNG"
    expect((await withBrand(db, {}, (tx) => brandImage(tx, b.brandId, "favicon")))?.type).toBe("image/png");
    await as((tx) => updateBrandLook(tx, b.brandId, { name: "CIY.Club", logo: KEEP_IMAGE, favicon: KEEP_IMAGE, accentColor: null, website: null, contactEmail: null, contactPhone: null, callingCode: "60" }, { type: "user", id: b.ownerId }));
    expect((await as((tx) => getBrandLook(tx, b.brandId)))!.logo).toBe(logo);
    expect(await withBrand(db, {}, (tx) => brandImage(tx, crypto.randomUUID(), "logo"))).toBeNull();
    expect(await withBrand(db, {}, (tx) => brandImage(tx, "not-an-id", "logo"))).toBeNull();
    expect(accentPalette("#0EA5E9").ink).toBe("#0F172A");
    expect(accentPalette("#0F766E").ink).toBe("#FFFFFF");
    expect(accentPalette(null).accent).toBe("#0F766E");
  });
});

describe("brand web addresses", () => {
  it("only the Master Admin adds them; before sign-in the address shows the brand's public look", async () => {
    const { addWebAddress, removeWebAddress, lookForHost, listWebAddresses, WebAddressError, createBrand, withBrand, withPlatform, updateBrandLook } = await import("../src");
    const { makeDb } = await import("./db");
    const db = await makeDb();
    const b = await createBrand(db, { owner: { email: "host@x.test", name: "Host Owner" }, brand: { name: "Host Co", slug: "host-co", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
    const masterId = crypto.randomUUID();
    await withBrand(db, { userId: masterId }, async (tx) => {
      await tx.query("SELECT set_config('app.platform', 'master', true)");
      await tx.query("INSERT INTO users (id, email, name, platform_role) VALUES ($1, 'm-host@rakancode.test', 'Admin', 'master')", [masterId]);
    });
    await withBrand(db, { brandId: b.brandId, userId: b.ownerId }, (tx) => updateBrandLook(tx, b.brandId, { name: "Host Co", logo: null, accentColor: "#0EA5E9", website: null, contactEmail: null, contactPhone: null, callingCode: "60" }, { type: "user", id: b.ownerId }));
    expect(await addWebAddress(db, masterId, b.brandId, "https://CRM.Host.example/sign-in", "Set up their address")).toBe("crm.host.example");
    // The owner can't add addresses themselves.
    await expect(withBrand(db, { brandId: b.brandId, userId: b.ownerId }, (tx) => tx.query("INSERT INTO brand_web_addresses (host, brand_id) VALUES ('x.host.example', $1)", [b.brandId]))).rejects.toThrow(/platform owner/);
    // Starter has no own web address: nothing shows yet.
    expect(await withBrand(db, {}, (tx) => lookForHost(tx, "crm.host.example"))).toBeNull();
    await withPlatform(db, { masterId, brandId: b.brandId, mode: "write", reason: "upgrade" }, (tx) => tx.query("UPDATE brands SET package_id = 'global' WHERE id = $1", [b.brandId]));
    expect(await withBrand(db, {}, (tx) => lookForHost(tx, "crm.host.example:443"))).toEqual({ brandId: b.brandId, name: "Host Co", logo: null, accentColor: "#0EA5E9", favicon: null, headerStyle: "both", nameFont: null, signInHeading: null, nameColor: null });
    expect(await withBrand(db, {}, (tx) => lookForHost(tx, "crm.rakancode.com"))).toBeNull();
    // Nobody can read the table itself without a brand.
    expect(await withBrand(db, {}, (tx) => tx.query("SELECT * FROM brand_web_addresses"))).toHaveLength(0);
    await expect(addWebAddress(db, masterId, b.brandId, "crm.host.example", "again")).rejects.toBeInstanceOf(WebAddressError);
    await expect(addWebAddress(db, masterId, b.brandId, "not an address", "bad")).rejects.toBeInstanceOf(WebAddressError);
    expect((await listWebAddresses(db, masterId, b.brandId)).map((w) => w.host)).toEqual(["crm.host.example"]);
    await removeWebAddress(db, masterId, b.brandId, "crm.host.example", "test done");
    expect(await withBrand(db, {}, (tx) => lookForHost(tx, "crm.host.example"))).toBeNull();
  });
});
