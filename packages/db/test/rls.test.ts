import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { testDatabase } from "../src/testing";

let db: PGlite;
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

async function asBrand<T>(brand: string | null, fn: () => Promise<T>, opts: { master?: boolean; user?: string } = {}): Promise<T> {
  await db.exec("BEGIN");
  try {
    await db.query("SELECT set_config('app.brand_id', $1, true), set_config('app.platform', $2, true), set_config('app.user_id', $3, true)",
      [brand ?? "", opts.master ? "master" : "", opts.user ?? ""]);
    const r = await fn();
    await db.exec("COMMIT");
    return r;
  } catch (e) { await db.exec("ROLLBACK"); throw e; }
}

beforeAll(async () => {
  db = await testDatabase();
  await asBrand(null, async () => {
    await db.query("INSERT INTO brands (id, name, slug, package_id) VALUES ($1,'CIY.Club','ciyclub','global'), ($2,'Other brand','other','starter')", [A, B]);
    for (const [b, c] of [[A, "MY"], [B, "MY"]]) await db.query("INSERT INTO countries (brand_id, code, name, calling_code) VALUES ($1,$2,'Malaysia','60')", [b, c]);
    await db.query("INSERT INTO units (brand_id, country_code, type, name) VALUES ($1,'MY','hq','CIY.Club Malaysia HQ'), ($2,'MY','hq','Other HQ')", [A, B]);
  }, { master: true });
});

describe("walls between brands", () => {
  it("a brand sees only its own rows", async () => {
    const units = await asBrand(A, async () => (await db.query<{ name: string }>("SELECT name FROM units")).rows);
    expect(units.map((u) => u.name)).toEqual(["CIY.Club Malaysia HQ"]);
    const brands = await asBrand(B, async () => (await db.query<{ slug: string }>("SELECT slug FROM brands")).rows);
    expect(brands.map((b) => b.slug)).toEqual(["other"]);
  });

  it("no brand set means no rows, and writing into another brand is refused", async () => {
    expect((await asBrand(null, async () => db.query("SELECT * FROM units"))).rows).toHaveLength(0);
    await expect(asBrand(A, async () => db.query("INSERT INTO units (brand_id, country_code, type, name) VALUES ($1,'MY','branch','Sneaky')", [B])))
      .rejects.toThrow(/row-level security/);
  });

  it("the change history is append-only", async () => {
    await asBrand(A, async () => db.query("INSERT INTO audit_log (brand_id, actor_type, entity, entity_id, action) VALUES ($1,'system','units','x','create')", [A]));
    await expect(asBrand(A, async () => db.query("UPDATE audit_log SET action = 'edited'"))).rejects.toThrow(/permission denied|append-only/);
    await expect(asBrand(A, async () => db.query("DELETE FROM audit_log"))).rejects.toThrow(/permission denied|append-only/);
  });

  it("the platform log is invisible to brands and only writable in master mode", async () => {
    const master = "44444444-4444-4444-8444-444444444444";
    await asBrand(null, async () => db.query("INSERT INTO users (id, email, name, platform_role) VALUES ($1,'owner@rakancode.com','Master','master')", [master]), { master: true });
    await asBrand(A, async () => db.query("INSERT INTO platform_access_log (master_id, brand_id, mode, reason) VALUES ($1,$2,'read','support request')", [master, A]), { master: true });
    expect((await asBrand(A, async () => db.query("SELECT * FROM platform_access_log"))).rows).toHaveLength(0);
    await expect(asBrand(A, async () => db.query("INSERT INTO platform_access_log (master_id, brand_id, mode, reason) VALUES ($1,$2,'read','sneak')", [master, A])))
      .rejects.toThrow(/row-level security/);
    // The app role has no update or delete right on it, so even master mode cannot change it.
    await expect(asBrand(null, async () => db.query("UPDATE platform_access_log SET reason = 'changed'"), { master: true })).rejects.toThrow(/permission denied/);
    await expect(asBrand(null, async () => db.query("DELETE FROM platform_access_log"), { master: true })).rejects.toThrow(/permission denied/);
    const rows = await asBrand(null, async () => (await db.query<{ reason: string }>("SELECT reason FROM platform_access_log")).rows, { master: true });
    expect(rows.map((r) => r.reason)).toEqual(["support request"]);
  });

  it("nobody can make themselves Master Admin", async () => {
    await expect(asBrand(null, async () => db.query("INSERT INTO users (email, platform_role) VALUES ('x@y.com','master')"))).rejects.toThrow(/row-level security/);
  });

  it("people are visible only inside brands they belong to", async () => {
    // Sign-up picks the id itself and acts as that person, so the new row is visible to its own session.
    const uid = "33333333-3333-4333-8333-333333333333";
    await asBrand(null, async () => db.query("INSERT INTO users (id, email, name) VALUES ($1,'rosy@ciyclub.com.my','Rosy')", [uid]), { user: uid });
    await asBrand(A, async () => db.query("INSERT INTO memberships (brand_id, user_id, staff_id) VALUES ($1,$2,'6017')", [A, uid]));
    const inA = await asBrand(A, async () => (await db.query("SELECT email FROM users WHERE email = 'rosy@ciyclub.com.my'")).rows);
    const inB = await asBrand(B, async () => (await db.query("SELECT email FROM users WHERE email = 'rosy@ciyclub.com.my'")).rows);
    expect(inA).toHaveLength(1);
    expect(inB).toHaveLength(0);
  });
});

describe("sign-in accounts", () => {
  it("a new sign-in account becomes a person with the same id", async () => {
    const id = "55555555-5555-4555-8555-555555555555";
    await db.query("INSERT INTO auth.\"user\" (id, name, email) VALUES ($1, 'Siva', 'Siva@CIYclub.com.my')", [id]);
    const me = await asBrand(null, async () => (await db.query("SELECT email, name FROM users WHERE id = $1", [id])).rows, { user: id });
    expect(me).toEqual([{ email: "siva@ciyclub.com.my", name: "Siva" }]);
  });
});

describe("brand switcher", () => {
  it("a person sees their own brands before choosing one, and nothing else of them", async () => {
    const uid = "33333333-3333-4333-8333-333333333333"; // Rosy, a member of brand A only
    const mine = await asBrand(null, async () => (await db.query<{ slug: string }>("SELECT slug FROM brands")).rows, { user: uid });
    expect(mine.map((b) => b.slug)).toEqual(["ciyclub"]);
    expect((await asBrand(null, async () => db.query("SELECT * FROM units"), { user: uid })).rows).toHaveLength(0);
  });
});

describe("what the app role may change", () => {
  it("reads packages but cannot change them or the migration record", async () => {
    const pg = await testDatabase();
    const rows = await pg.query<{ id: string }>("SELECT id FROM packages ORDER BY position");
    expect(rows.rows.map((r) => r.id)).toEqual(["starter", "business", "network", "global"]);
    await expect(pg.query("UPDATE packages SET limits = '{}' WHERE id = 'starter'")).rejects.toThrow(/permission denied/);
    await expect(pg.query("INSERT INTO packages (id, name, position) VALUES ('free', 'Free', 9)")).rejects.toThrow(/permission denied/);
    await expect(pg.query("SELECT * FROM schema_migrations")).rejects.toThrow(/permission denied/);
    await expect(pg.query("UPDATE audit_log SET action = 'x'")).rejects.toThrow(/permission denied/);
  });
});
