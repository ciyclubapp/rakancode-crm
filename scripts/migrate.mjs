// Applies database migrations to a real Neon branch.
// Usage: MIGRATION_DATABASE_URL=<owner connection string, from your password manager> node scripts/migrate.mjs
// Uses the owner role (it creates tables); the app itself connects as rakancode_crm_web.
import postgres from "postgres";
import { migrate } from "../packages/db/src/migrate.ts";

const url = process.env.MIGRATION_DATABASE_URL;
if (!url) { console.error("Set MIGRATION_DATABASE_URL (owner connection string). Never paste it into code or chat."); process.exit(1); }
const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
const runner = {
  exec: (q) => sql.unsafe(q),
  query: async (q, p) => ({ rows: await sql.unsafe(q, p) }),
};
try {
  const applied = await migrate(runner);
  console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Already up to date.");
  const [app] = await sql`SELECT rolbypassrls FROM pg_roles WHERE rolname = 'rakancode_crm_web'`;
  if (!app) console.warn("Warning: role rakancode_crm_web does not exist on this branch yet (see docs/setup/staging.md).");
  else if (app.rolbypassrls) { console.error("STOP: rakancode_crm_web can bypass row-level security. Fix the role before deploying."); process.exitCode = 1; }
} finally {
  await sql.end();
}
