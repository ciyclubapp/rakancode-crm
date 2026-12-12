-- 12 Dec 2026. The app may read the package list but never change it (packages and their limits change
-- only through a migration), and it has no business with the migration record.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    REVOKE INSERT, UPDATE, DELETE ON packages FROM rakancode_crm_web;
    REVOKE ALL ON schema_migrations FROM rakancode_crm_web;
  END IF;
END $$;
