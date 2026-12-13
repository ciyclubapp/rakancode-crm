-- 13 Dec 2026. Suspending a branch (and deleting an empty one).
-- Suspended by HQ (the brand owner, or the Master Admin): nobody keeps branch-level access to it, and only
-- HQ resumes it. Suspended by its own Branch owner: its staff lose access, the Branch owner keeps it and
-- can resume. Deleting is for branches that never got leads, people, invitations or lead sources.
ALTER TABLE units DROP CONSTRAINT units_status_check;
ALTER TABLE units ADD CONSTRAINT units_status_check CHECK (status IN ('open', 'coming_soon', 'closed', 'suspended'));
ALTER TABLE units
  ADD COLUMN suspended_by text CHECK (suspended_by IN ('hq', 'branch')),
  ADD COLUMN suspended_at timestamptz;
ALTER TABLE units ADD CONSTRAINT units_suspended_check CHECK ((status = 'suspended') = (suspended_by IS NOT NULL));

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT DELETE ON units TO rakancode_crm_web;
  END IF;
END $$;
