-- Team and roles, 13 Dec 2026.
-- Every brand gets one simple standard set: Owner, Manager, Admin, Sales, Marketing, Branch manager,
-- Viewer. The earlier starting roles stay in the table (unlisted) for the industry packs that come later.
-- Brands rename roles (Business and up) and make their own (Network and up). People are invited by a
-- secret link (only its hash is kept) and fill in their own sign-in; the inviter gives name, email,
-- mobile with country code and roles.

ALTER TABLE roles ADD COLUMN listed boolean NOT NULL DEFAULT true;          -- shown in the role picker
ALTER TABLE roles ADD COLUMN position int NOT NULL DEFAULT 100;
ALTER TABLE roles ADD COLUMN description text NOT NULL DEFAULT '';
ALTER TABLE roles ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();

UPDATE roles SET listed = false WHERE brand_id IS NULL AND id IN ('director', 'ops', 'branch_admin', 'coach', 'finance_invoice', 'finance_verify');

UPDATE roles SET position = 1, name = 'Owner', description = 'Everything. Cannot be removed.' WHERE id = 'owner';
UPDATE roles SET position = 3, name = 'Admin', permissions = ARRAY['users.manage','leads.view_all','leads.edit','leads.import','data.cleanup'],
                 description = 'Invite people, give roles, import lists.' WHERE id = 'admin';
UPDATE roles SET position = 4, name = 'Sales', permissions = ARRAY['leads.view_own','leads.edit','messages.send'],
                 description = 'Work their own leads and message them.' WHERE id = 'sales';
UPDATE roles SET position = 5, name = 'Marketing', permissions = ARRAY['sources.manage','leads.view_pipeline','reports.sources'],
                 description = 'Lead sources, form links and reports. Sees leads without changing them.' WHERE id = 'marketing';

INSERT INTO roles (id, brand_id, name, permissions, sensitive, position, description) VALUES
  ('manager', NULL, 'Manager',
     ARRAY['leads.view_all','leads.edit','leads.reassign','leads.import','sources.manage','pipelines.manage','users.manage',
           'branches.manage','sequences.manage','reports.team','reports.sources','prices.see','settings.manage'],
     true, 2, 'Everything except billing and ownership.'),
  ('branch_manager', NULL, 'Branch manager', ARRAY['leads.view_unit','leads.edit','leads.reassign','messages.send','reports.team'],
     false, 6, 'Runs their branch''s leads.'),
  ('viewer', NULL, 'Viewer', ARRAY['reports.view'], false, 7, 'Reports and totals only.');

-- A brand's own name for a standard role ("Sales" -> "Business Consultant").
CREATE TABLE role_labels (
  brand_id  uuid NOT NULL REFERENCES brands(id),
  role_id   text NOT NULL REFERENCES roles(id),
  label     text NOT NULL CHECK (length(label) BETWEEN 2 AND 60),
  PRIMARY KEY (brand_id, role_id)
);

-- What each person filled in or was given. Phone as digits with country code.
ALTER TABLE memberships ADD COLUMN full_name text;
ALTER TABLE memberships ADD COLUMN mobile text CHECK (mobile ~ '^[0-9]{8,15}$');
ALTER TABLE memberships ADD COLUMN can_see_prices boolean NOT NULL DEFAULT false;
ALTER TABLE memberships ADD COLUMN available_for_leads boolean NOT NULL DEFAULT true;
ALTER TABLE memberships ADD COLUMN photo text CHECK (photo IS NULL OR (photo LIKE 'data:image/%' AND length(photo) <= 300000));
ALTER TABLE memberships ADD COLUMN language text;
ALTER TABLE memberships ADD COLUMN ends_on date;                           -- the whole membership, if temporary
ALTER TABLE memberships ADD COLUMN left_at timestamptz;

CREATE TABLE invitations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id        uuid NOT NULL REFERENCES brands(id),
  email           text NOT NULL CHECK (email = lower(email) AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  full_name       text NOT NULL CHECK (length(full_name) BETWEEN 2 AND 120),
  mobile          text NOT NULL CHECK (mobile ~ '^[0-9]{8,15}$'),
  roles           jsonb NOT NULL,                     -- [{ "role": "sales", "scope_type": "pipeline", "scope_id": "<uuid>" }]
  can_see_prices  boolean NOT NULL DEFAULT false,
  ends_on         date,
  staff_id        text,
  token_hash      text NOT NULL UNIQUE,
  invited_by      uuid NOT NULL REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL DEFAULT now() + interval '14 days',
  accepted_at     timestamptz,
  accepted_by     uuid REFERENCES users(id),
  revoked_at      timestamptz,
  UNIQUE (brand_id, id)
);
CREATE UNIQUE INDEX one_open_invitation_per_email ON invitations (brand_id, email) WHERE accepted_at IS NULL AND revoked_at IS NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['role_labels','invitations'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY brand_wall ON %I USING (brand_id = app_brand() OR app_is_master()) WITH CHECK (brand_id = app_brand() OR app_is_master())', t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON role_labels, invitations TO rakancode_crm_web;
  END IF;
END $$;

-- Opening an invitation happens before the person belongs to the brand. Like source_for_link, this
-- returns only what the join page shows, for a valid, open, unexpired invitation.
CREATE FUNCTION invitation_for_token(p_hash text)
  RETURNS TABLE (invitation_id uuid, brand_id uuid, brand_name text, email text, full_name text, mobile text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT i.id, i.brand_id, b.name, i.email, i.full_name, i.mobile FROM invitations i JOIN brands b ON b.id = i.brand_id
      WHERE i.token_hash = p_hash AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now() AND b.status <> 'closed' $$;
REVOKE ALL ON FUNCTION invitation_for_token(text) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT EXECUTE ON FUNCTION invitation_for_token(text) TO rakancode_crm_web;
  END IF;
END $$;
