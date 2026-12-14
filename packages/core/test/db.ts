// The database tests run on: in-memory PGlite by default, or a real PostgreSQL when TEST_DATABASE_URL is
// set (CI does both). Real PostgreSQL through postgres.js is what Neon runs, and it caught a JSON bug
// PGlite hid. Each test file gets its own fresh database with every migration and the real app role.
import postgres from "postgres";
import { testDatabase } from "@rakancode/db/testing";
import { migrate } from "@rakancode/db/migrate";
import { fromPGlite, fromPostgres, type Database } from "../src";

const ends: (() => Promise<unknown>)[] = [];

export async function makeDb(): Promise<Database> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return fromPGlite(await testDatabase());
  const name = `t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const admin = postgres(url, { max: 1, onnotice: () => {} });
  await admin.unsafe(`CREATE DATABASE ${name}`);
  // Test files run in parallel: on a fresh server two may try to create the role at once.
  for (const role of ["rakancode_crm_web LOGIN", "rakancode_gateway NOLOGIN"]) {
    await admin.unsafe(`CREATE ROLE ${role} NOBYPASSRLS`).catch((e: { code?: string }) => {
      if (e.code !== "42710" && e.code !== "23505") throw e;   // already exists
    });
  }
  // Migrations also change roles (ALTER ROLE, GRANT), which are shared by the whole server: two files
  // migrating at once can fail with "tuple concurrently updated". One migration at a time.
  await admin.unsafe("SELECT pg_advisory_lock(727274)");
  try {
    const owner = postgres(url.replace(/\/[^/?]*(\?|$)/, `/${name}$1`), { max: 1, onnotice: () => {} });
    await migrate({ exec: (q) => owner.unsafe(q), query: async (q, p) => ({ rows: (await owner.unsafe(q, p as never[])) as never[] }) });
    await owner.end();
  } finally {
    await admin.unsafe("SELECT pg_advisory_unlock(727274)");
    await admin.end();
  }
  const u = new URL(url);
  u.username = "rakancode_crm_web"; u.password = ""; u.pathname = `/${name}`;
  const app = postgres(u.toString(), { max: 1, prepare: false, fetch_types: false, onnotice: () => {} });
  ends.push(() => app.end());
  return fromPostgres(app);
}

export async function closeDbs() {
  await Promise.all(ends.splice(0).map((f) => f()));
}
