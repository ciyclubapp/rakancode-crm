-- 13 Dec 2026. Branches (centres) on screen, and the Branch owner role.
-- A branch keeps a contact number and address. Branch owners (e.g. a sublicensee) run their own
-- branches: they see and work those branches' leads and invite their own staff there, giving only
-- roles below their own. Prices: a per-person tick, on by default for branch owners in the screens.
ALTER TABLE units
  ADD COLUMN contact_phone text CHECK (contact_phone ~ '^[0-9]{8,15}$'),
  ADD COLUMN address       text CHECK (length(address) <= 300);

UPDATE roles SET position = position + 1 WHERE brand_id IS NULL AND position >= 6;
INSERT INTO roles (id, brand_id, name, permissions, sensitive, position, description, listed) VALUES
  ('branch_owner', NULL, 'Branch owner',
     ARRAY['leads.view_unit','leads.view_own','leads.edit','leads.reassign','leads.import','messages.send','reports.team','reports.view','users.manage'],
     true, 6, 'Runs their own branches: their leads and reports, and invites their own staff there.', true)
ON CONFLICT (id) DO NOTHING;
