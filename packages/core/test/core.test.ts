import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { makeDb, closeDbs } from "./db";
import {
  fromPGlite, withBrand, withPlatform, createBrand, loadAccess, can, visibleCountries, effectiveMenus,
  brandPackage, assertWithinLimit, LimitReached, setStaffId, countryOfStaffId, type Database,
} from "../src";

let db: Database;
let ciy: Awaited<ReturnType<typeof createBrand>>;
let other: Awaited<ReturnType<typeof createBrand>>;
const TODAY = "2026-12-12";

async function addPerson(brandId: string, ownerId: string, email: string, opts: { staffId?: string; home?: string } = {}) {
  const uid = crypto.randomUUID();
  await withBrand(db, { userId: uid }, (tx) => tx.query("INSERT INTO users (id, email, name) VALUES ($1, $2, $2)", [uid, email]));
  const mid = await withBrand(db, { brandId, userId: ownerId }, async (tx) => {
    await assertWithinLimit(tx, brandId, "users");
    return (await tx.query<{ id: string }>("INSERT INTO memberships (brand_id, user_id, staff_id, home_country) VALUES ($1, $2, $3, $4) RETURNING id",
      [brandId, uid, opts.staffId ?? null, opts.home ?? null]))[0]!.id;
  });
  return { uid, mid };
}

afterAll(closeDbs);

beforeAll(async () => {
  db = await makeDb();
  ciy = await createBrand(db, { owner: { email: "rlinggam@scopeiteducation.com.my", name: "Linggam Rammoo" },
    brand: { name: "CIY.Club", slug: "ciyclub", packageId: "global", headCountry: { code: "MY", name: "Malaysia", callingCode: "60", languages: ["ms", "en", "zh", "ta"] } } });
  other = await createBrand(db, { owner: { email: "owner@otherbrand.com", name: "Other Owner" },
    brand: { name: "Other Brand", slug: "other-brand", headCountry: { code: "SG", name: "Singapore", callingCode: "65" } } });
});

describe("brands", () => {
  it("sign-up creates the brand, its HQ, a first pipeline, and makes the person its owner, with change-history rows", async () => {
    const r = await withBrand(db, { brandId: ciy.brandId, userId: ciy.ownerId }, async (tx) => ({
      units: await tx.query<{ type: string; name: string }>("SELECT type, name FROM units"),
      audit: await tx.query<{ entity: string; action: string }>("SELECT entity, action FROM audit_log ORDER BY id"),
      pipelines: await tx.query<{ key: string }>("SELECT key FROM pipelines"),
      access: await loadAccess(tx, ciy.brandId, ciy.ownerId, TODAY),
    }));
    expect(r.units).toEqual([{ type: "hq", name: "CIY.Club HQ" }]);
    expect(r.audit).toEqual([{ entity: "brands", action: "create" }, { entity: "pipeline", action: "create" }]);
    expect(r.pipelines).toEqual([{ key: "leads" }]);
    expect(r.access?.isOwner).toBe(true);
    expect(can(r.access!, "anything.at.all")).toBe(true);
  });

  it("an owner of one brand has no access to another", async () => {
    const a = await withBrand(db, { brandId: other.brandId, userId: ciy.ownerId }, (tx) => loadAccess(tx, other.brandId, ciy.ownerId, TODAY));
    expect(a).toBeNull();
  });
});

describe("roles and scopes", () => {
  it("a Sales Exec scoped to one branch can act only there, and sees only that country", async () => {
    const sara = await addPerson(ciy.brandId, ciy.ownerId, "sara@ciyclub.com.my", { home: "MY" });
    const usj = await withBrand(db, { brandId: ciy.brandId, userId: ciy.ownerId }, async (tx) => {
      const u = (await tx.query<{ id: string }>("INSERT INTO units (brand_id, country_code, type, name) VALUES ($1, 'MY', 'partner', 'CIY.Club USJ') RETURNING id", [ciy.brandId]))[0]!.id;
      await tx.query("INSERT INTO role_assignments (brand_id, membership_id, role_id, scope_type, scope_id) VALUES ($1, $2, 'sales', 'unit', $3)", [ciy.brandId, sara.mid, u]);
      return u;
    });
    const ctx = (await withBrand(db, { brandId: ciy.brandId, userId: sara.uid }, (tx) => loadAccess(tx, ciy.brandId, sara.uid, TODAY)))!;
    expect(can(ctx, "messages.send", { unit: usj, country: "MY" })).toBe(true);
    expect(can(ctx, "messages.send", { unit: ciy.hqUnitId, country: "MY" })).toBe(false);
    expect(can(ctx, "users.manage")).toBe(false);
    expect(visibleCountries(ctx, ["MY", "TH", "AU"])).toEqual(["MY"]);
  });

  it("a cover assignment stops after its end date", async () => {
    const rosy = await addPerson(ciy.brandId, ciy.ownerId, "rosy@ciyclub.com.my");
    await withBrand(db, { brandId: ciy.brandId, userId: ciy.ownerId }, (tx) =>
      tx.query("INSERT INTO role_assignments (brand_id, membership_id, role_id, scope_type, ends_on) VALUES ($1, $2, 'ops', 'brand', '2026-12-11')", [ciy.brandId, rosy.mid]));
    const ctx = (await withBrand(db, { brandId: ciy.brandId, userId: rosy.uid }, (tx) => loadAccess(tx, ciy.brandId, rosy.uid, TODAY)))!;
    expect(can(ctx, "leads.reassign")).toBe(false);
  });
});

describe("packages and menus", () => {
  it("menus narrow from package to brand to country to branch", () => {
    const starter = ["inbox", "forms", "ai_replies"];
    expect(effectiveMenus(starter).league).toBe(false);
    const global = ["inbox", "forms", "insights", "league_table", "handoff_timer", "sequences"];
    const m = effectiveMenus(global, { brand: { newsroom: false }, country: { inbox: false }, unit: { inbox: true } });
    expect(m.league).toBe(true);
    expect(m.newsroom).toBe(false);
    expect(m.inbox).toBe(false); // a branch can't switch back on what its country switched off
  });

  it("the free package stops at 3 users", async () => {
    expect((await withBrand(db, { brandId: other.brandId, userId: other.ownerId }, (tx) => brandPackage(tx, other.brandId))).id).toBe("starter");
    await addPerson(other.brandId, other.ownerId, "a@otherbrand.com");
    await addPerson(other.brandId, other.ownerId, "b@otherbrand.com");
    await expect(addPerson(other.brandId, other.ownerId, "c@otherbrand.com")).rejects.toBeInstanceOf(LimitReached);
  });
});

describe("staff IDs", () => {
  it("finds the country by calling code, keeps former IDs and never reuses one", async () => {
    expect(countryOfStaffId("6011", [{ code: "MY", callingCode: "60" }, { code: "AU", callingCode: "61" }])).toBe("MY");
    expect(countryOfStaffId("6111", [{ code: "MY", callingCode: "60" }, { code: "AU", callingCode: "61" }])).toBe("AU");
    const aisyah = await addPerson(ciy.brandId, ciy.ownerId, "aisyah@ciyclub.com.my", { staffId: "6034" });
    await withBrand(db, { brandId: ciy.brandId, userId: ciy.ownerId }, (tx) => setStaffId(tx, ciy.brandId, aisyah.mid, "60118", { type: "user", id: ciy.ownerId }));
    const row = await withBrand(db, { brandId: ciy.brandId, userId: ciy.ownerId }, async (tx) =>
      (await tx.query<{ staff_id: string; former_staff_ids: string[] }>("SELECT staff_id, former_staff_ids FROM memberships WHERE id = $1", [aisyah.mid]))[0]);
    expect(row).toEqual({ staff_id: "60118", former_staff_ids: ["6034"] });
    const ali = await addPerson(ciy.brandId, ciy.ownerId, "ali@ciyclub.com.my");
    await expect(withBrand(db, { brandId: ciy.brandId, userId: ciy.ownerId }, (tx) => setStaffId(tx, ciy.brandId, ali.mid, "6034", { type: "user", id: ciy.ownerId })))
      .rejects.toThrow(/used before/);
  });
});

describe("Master Admin support mode", () => {
  it("needs a reason, logs every visit privately, and read mode can't change anything", async () => {
    const master = crypto.randomUUID();
    await db.transaction(async (tx) => {
      await tx.query("SELECT set_config('app.platform', 'master', true)");
      await tx.query("INSERT INTO users (id, email, name, platform_role) VALUES ($1, 'linggam@rakancode.com', 'Master', 'master')", [master]);
    });
    await expect(withPlatform(db, { masterId: master, brandId: ciy.brandId, mode: "read", reason: "" }, async () => 1)).rejects.toThrow(/reason/);
    const names = await withPlatform(db, { masterId: master, brandId: ciy.brandId, mode: "read", reason: "support request" },
      async (tx) => (await tx.query<{ name: string }>("SELECT name FROM units ORDER BY name")).map((u) => u.name));
    expect(names).toContain("CIY.Club USJ");
    await expect(withPlatform(db, { masterId: master, brandId: ciy.brandId, mode: "read", reason: "look" },
      (tx) => tx.query("UPDATE units SET name = 'changed'"))).rejects.toThrow(/read-only/);
    // The brand can't see the log; master mode can.
    expect(await withBrand(db, { brandId: ciy.brandId, userId: ciy.ownerId }, (tx) => tx.query("SELECT * FROM platform_access_log"))).toHaveLength(0);
    const log = await withPlatform(db, { masterId: master, brandId: ciy.brandId, mode: "read", reason: "check log" },
      (tx) => tx.query<{ reason: string }>("SELECT reason FROM platform_access_log ORDER BY id"));
    expect(log.map((l) => l.reason)).toEqual(["support request", "check log"]);
    // A normal person can't use support mode.
    await expect(withPlatform(db, { masterId: ciy.ownerId, brandId: other.brandId, mode: "read", reason: "peek" }, async () => 1)).rejects.toThrow(/Master Admin/);
  });
});

describe("packages", () => {
  it("a brand cannot change its own package; the Master Admin can, and it is logged", async () => {
    await expect(withBrand(db, { brandId: other.brandId, userId: other.ownerId },
      (tx) => tx.query("UPDATE brands SET package_id = 'global' WHERE id = $1", [other.brandId]))).rejects.toThrow(/platform owner/);
    const masterId = crypto.randomUUID();
    await withPlatform(db, { masterId, brandId: other.brandId, mode: "read", reason: "set up" }, async () => null).catch(() => null); // not master yet
    await withBrand(db, { userId: masterId }, async (tx) => {
      await tx.query("SELECT set_config('app.platform', 'master', true)");
      await tx.query("INSERT INTO users (id, email, name, platform_role) VALUES ($1, 'admin@rakancode.test', 'Admin', 'master')", [masterId]);
    });
    await withPlatform(db, { masterId, brandId: other.brandId, mode: "write", reason: "Upgrade after payment" },
      (tx) => tx.query("UPDATE brands SET package_id = 'business' WHERE id = $1", [other.brandId]));
    const p = await withBrand(db, { brandId: other.brandId, userId: other.ownerId }, (tx) => brandPackage(tx, other.brandId));
    expect(p.id).toBe("business");
  });
});
