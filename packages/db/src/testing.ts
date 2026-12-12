// Test database: in-memory PostgreSQL (PGlite) with the real migrations and a non-superuser app role,
// so row-level security is enforced exactly as on Neon.
import { PGlite } from "@electric-sql/pglite";
import { migrate } from "./migrate";

export const APP_ROLE = "rakancode_crm_web";

export async function testDatabase(): Promise<PGlite> {
  const pg = new PGlite();
  await migrate(pg);
  await pg.exec(`
    CREATE ROLE ${APP_ROLE} NOLOGIN;
    GRANT USAGE ON SCHEMA public, auth TO ${APP_ROLE};
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public, auth TO ${APP_ROLE};
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public, auth TO ${APP_ROLE};
    SET ROLE ${APP_ROLE};
  `);
  return pg;
}
