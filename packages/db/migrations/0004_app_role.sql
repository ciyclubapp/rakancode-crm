-- The app's own database role, 12 Dec 2026. The app signs in as rakancode_crm_web, never as the owner, so
-- row-level security always applies. The role itself (with its password) is created once per Neon branch
-- by a person (docs/setup/staging.md); this migration only gives it what it needs, if it exists.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT USAGE ON SCHEMA public, auth TO rakancode_crm_web;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public, auth TO rakancode_crm_web;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public, auth TO rakancode_crm_web;
    REVOKE UPDATE, DELETE ON audit_log, platform_access_log FROM rakancode_crm_web;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public, auth GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO rakancode_crm_web;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public, auth GRANT USAGE, SELECT ON SEQUENCES TO rakancode_crm_web;
  END IF;
END $$;
