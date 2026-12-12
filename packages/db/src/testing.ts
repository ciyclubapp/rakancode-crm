// Test database: in-memory PostgreSQL (PGlite) with the real migrations and the real app role.
// The role exists before migrating, so it gets exactly the rights the migrations give it on Neon,
// and row-level security is enforced as it is there.
import { PGlite } from "@electric-sql/pglite";
import { migrate } from "./migrate";

export const APP_ROLE = "rakancode_crm_web";

export async function testDatabase(): Promise<PGlite> {
  const pg = new PGlite();
  await pg.exec(`CREATE ROLE ${APP_ROLE} NOLOGIN NOBYPASSRLS`);
  await migrate(pg);
  await pg.exec(`SET ROLE ${APP_ROLE}`);
  return pg;
}
