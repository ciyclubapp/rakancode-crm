// Local development database: in-memory PostgreSQL (PGlite) with every migration applied, served on
// localhost:5433 (several connections share the one in-memory database; fine for one developer), acting as the non-superuser app role so row-level security works exactly as on Neon.
// Usage: node scripts/dev-db.mjs   then   DATABASE_URL=postgres://postgres@localhost:5433/postgres pnpm --filter @rakancode/web dev
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = new URL("../packages/db/migrations/", import.meta.url).pathname;
const db = await PGlite.create();
await db.exec("CREATE ROLE rakancode_crm_web NOLOGIN NOBYPASSRLS"); // before migrating, as on Neon
await db.exec("CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
for (const f of readdirSync(dir).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort()) {
  await db.exec(readFileSync(join(dir, f), "utf8"));
  await db.query("INSERT INTO schema_migrations (name) VALUES ($1)", [f]);
  console.log("applied", f);
}
await db.exec("SET ROLE rakancode_crm_web");
const server = new PGLiteSocketServer({ db, maxConnections: 20, port: Number(process.env.PORT ?? 5433), host: "127.0.0.1" });
await server.start();
console.log("dev database ready on 127.0.0.1:" + (process.env.PORT ?? 5433));
