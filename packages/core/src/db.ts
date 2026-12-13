// The one way the app talks to PostgreSQL: every unit of work is a transaction that first tells the
// database whose it is (brand, person, or Master Admin support mode). Row-level security does the rest.
export interface Tx {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
}
export interface Database {
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
}

/** Adapter for PGlite (tests, local). */
export function fromPGlite(pg: {
  transaction<T>(fn: (tx: { query: (q: string, p?: unknown[]) => Promise<{ rows: unknown[] }> }) => Promise<T>): Promise<T>;
}): Database {
  return {
    transaction: (fn) => pg.transaction((t) => fn({ query: async <T>(q: string, p?: unknown[]) => (await t.query(q, p)).rows as T[] })),
  };
}

/** Adapter for postgres.js (Neon through Hyperdrive). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function fromPostgres(sql: { begin: (fn: (tx: any) => Promise<any>) => Promise<any> }): Database {
  return {
    transaction: <T>(fn: (tx: Tx) => Promise<T>) =>
      sql.begin((t: { unsafe: (q: string, p?: unknown[]) => Promise<unknown> }) =>
        fn({ query: async <R>(q: string, p?: unknown[]) => (await t.unsafe(q, p)) as R[] })) as Promise<T>,
  };
}

export interface Who { brandId?: string | null; userId?: string | null }

/** Run fn inside one transaction scoped to a brand (and person). */
export function withBrand<T>(db: Database, who: Who, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query("SELECT set_config('app.brand_id', $1, true), set_config('app.user_id', $2, true), set_config('app.platform', '', true)",
      [who.brandId ?? "", who.userId ?? ""]);
    return fn(tx);
  });
}

export interface PlatformVisit { masterId: string; brandId: string; mode: "read" | "write"; reason: string; detail?: unknown }

/**
 * Master Admin support mode: opens one brand, and ALWAYS writes the private platform log first,
 * in the same transaction. Read mode refuses any write by making the transaction read-only.
 */
export async function withPlatform<T>(db: Database, visit: PlatformVisit, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!visit.reason || visit.reason.trim().length < 3) throw new Error("A reason is required to open a brand");
  return db.transaction(async (tx) => {
    await tx.query("SELECT set_config('app.platform', 'master', true), set_config('app.brand_id', $1, true), set_config('app.user_id', $2, true)",
      [visit.brandId, visit.masterId]);
    const master = await tx.query<{ ok: boolean }>("SELECT platform_role = 'master' AS ok FROM users WHERE id = $1", [visit.masterId]);
    if (!master[0]?.ok) throw new Error("Only the Master Admin can open a brand");
    await tx.query("INSERT INTO platform_access_log (master_id, brand_id, mode, reason, detail) VALUES ($1, $2, $3, $4, $5::text::jsonb)",
      [visit.masterId, visit.brandId, visit.mode, visit.reason.trim(), visit.detail === undefined ? null : JSON.stringify(visit.detail)]);
    if (visit.mode === "read") await tx.query("SET TRANSACTION READ ONLY");
    return fn(tx);
  });
}

/**
 * The Master Admin's own pages (the brand directory, packages, the visit log): platform-wide and
 * read-only. Shows facts about brands (name, package, counts), never a brand's leads or people;
 * those need withPlatform, which asks for a reason and logs the visit.
 */
export async function withMaster<T>(db: Database, masterId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query("SELECT set_config('app.platform', 'master', true), set_config('app.brand_id', '', true), set_config('app.user_id', $1, true)", [masterId]);
    const master = await tx.query<{ ok: boolean }>("SELECT platform_role = 'master' AS ok FROM users WHERE id = $1", [masterId]);
    if (!master[0]?.ok) throw new Error("Only the Master Admin can open the platform console");
    await tx.query("SET TRANSACTION READ ONLY");
    return fn(tx);
  });
}
