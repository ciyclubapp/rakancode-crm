-- Rakancode CRM, phase 1: foundation (12 Dec 2026).
-- Brands, countries, units, people, roles, packages, menus, change history and the private platform log.
--
-- Walls between brands: every brand-owned table has brand_id and row-level security (RLS) FORCED, so even
-- the table owner is filtered. The app sets the brand for each transaction:
--   SELECT set_config('app.brand_id', '<uuid>', true);
-- The Master Admin's support mode sets app.platform = 'master' (see core/withPlatform) and is always logged.
-- Times are UTC (timestamptz); phones are digits with country code; ids are uuids.


-- ------------------------------------------------------------------ helpers
CREATE FUNCTION app_brand() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.brand_id', true), '')::uuid $$;
CREATE FUNCTION app_is_master() RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT coalesce(current_setting('app.platform', true), '') = 'master' $$;

-- ------------------------------------------------------------------ platform level (no brand)
-- Packages: features and limits as data, so the platform owner can change them without code.
CREATE TABLE packages (
  id          text PRIMARY KEY,                       -- starter | business | network | global
  name        text NOT NULL,
  position    int  NOT NULL,
  features    text[] NOT NULL DEFAULT '{}',            -- feature keys switched on by this package
  limits      jsonb NOT NULL DEFAULT '{}',             -- e.g. {"users":3,"branches":1,"leads_per_month":100}
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- People. One person, one row, across all brands (a brand group owner signs in once).
CREATE TABLE users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email          text NOT NULL UNIQUE,
  name           text NOT NULL DEFAULT '',
  platform_role  text CHECK (platform_role IN ('master')),   -- only the platform owner
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE brand_groups (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name           text NOT NULL,
  owner_user_id  uuid NOT NULL REFERENCES users(id),
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE brands (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id         uuid REFERENCES brand_groups(id),
  name             text NOT NULL,
  slug             text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,40}$'),
  package_id       text NOT NULL REFERENCES packages(id) DEFAULT 'starter',
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('trial', 'active', 'read_only', 'closed')),
  sign_in_mode     text NOT NULL DEFAULT 'rakancode' CHECK (sign_in_mode IN ('rakancode', 'hub')),
  hub_issuer       text,                                   -- OIDC issuer when sign_in_mode = 'hub'
  staff_id_mode    text NOT NULL DEFAULT 'none' CHECK (staff_id_mode IN ('none', 'hub', 'own')),
  web_address      text,                                   -- e.g. crm.ciyclub.app
  head_country     text,                                   -- ISO code, e.g. MY
  settings         jsonb NOT NULL DEFAULT '{}',            -- theme colours, mascot rotation, insights switch...
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------------ brand level (RLS)
CREATE TABLE countries (
  brand_id      uuid NOT NULL REFERENCES brands(id),
  code          text NOT NULL CHECK (code ~ '^[A-Z]{2}$'),
  name          text NOT NULL,
  calling_code  text NOT NULL CHECK (calling_code ~ '^[0-9]{1,4}$'),
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'planned', 'closed')),
  languages     text[] NOT NULL DEFAULT '{en}',
  PRIMARY KEY (brand_id, code)
);

CREATE TABLE units (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id      uuid NOT NULL REFERENCES brands(id),
  country_code  text NOT NULL,
  type          text NOT NULL CHECK (type IN ('hq', 'hq_managed', 'branch', 'partner', 'franchisee')),
  name          text NOT NULL,
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'coming_soon', 'closed')),
  postcode      text, town text, state text,
  settings      jsonb NOT NULL DEFAULT '{}',
  created_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (brand_id, country_code) REFERENCES countries(brand_id, code)
);
CREATE UNIQUE INDEX one_hq_per_country ON units (brand_id, country_code) WHERE type = 'hq';

-- A person's place in one brand.
CREATE TABLE memberships (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id         uuid NOT NULL REFERENCES brands(id),
  user_id          uuid NOT NULL REFERENCES users(id),
  staff_id         text,                                    -- e.g. CIY.Club ID 6011 (from the hub) or the brand's own
  former_staff_ids text[] NOT NULL DEFAULT '{}',
  super_admin_id   text,                                    -- brand Super Admin number, e.g. 001
  is_owner         boolean NOT NULL DEFAULT false,          -- brand owner: holds the brand-wide switches
  home_country     text,
  active           boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (brand_id, user_id)
);
CREATE UNIQUE INDEX staff_id_unique ON memberships (brand_id, staff_id) WHERE staff_id IS NOT NULL;
CREATE UNIQUE INDEX super_admin_id_unique ON memberships (brand_id, super_admin_id) WHERE super_admin_id IS NOT NULL;

-- Roles are bundles of permissions. brand_id NULL = a starting role every brand can copy.
CREATE TABLE roles (
  id           text NOT NULL,
  brand_id     uuid REFERENCES brands(id),
  name         text NOT NULL,
  permissions  text[] NOT NULL DEFAULT '{}',
  sensitive    boolean NOT NULL DEFAULT false,
  PRIMARY KEY (id)
);

CREATE TABLE role_assignments (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id       uuid NOT NULL REFERENCES brands(id),
  membership_id  uuid NOT NULL REFERENCES memberships(id),
  role_id        text NOT NULL REFERENCES roles(id),
  scope_type     text NOT NULL CHECK (scope_type IN ('brand', 'country', 'unit', 'pipeline')),
  scope_id       text,
  ends_on        date,                                     -- last valid day, Asia/Kuala_Lumpur by default
  ended_at       timestamptz,
  created_by     uuid REFERENCES users(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope_type = 'brand') = (scope_id IS NULL))
);

-- Menus narrow in four steps: package -> brand -> country -> unit. A row here only switches OFF
-- (or back ON within what the level above allows).
CREATE TABLE menu_settings (
  brand_id    uuid NOT NULL REFERENCES brands(id),
  level       text NOT NULL CHECK (level IN ('brand', 'country', 'unit')),
  ref         text NOT NULL,                               -- '' for brand, country code, or unit id
  menu        text NOT NULL,
  enabled     boolean NOT NULL,
  PRIMARY KEY (brand_id, level, ref, menu)
);

-- Change history: append-only, written in the same transaction as the change it records.
CREATE TABLE audit_log (
  id           bigserial PRIMARY KEY,
  brand_id     uuid NOT NULL REFERENCES brands(id),
  actor_type   text NOT NULL CHECK (actor_type IN ('user', 'ai', 'system', 'platform')),
  actor_id     text,
  entity       text NOT NULL,
  entity_id    text NOT NULL,
  action       text NOT NULL,
  field        text,
  old_value    jsonb,
  new_value    jsonb,
  at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_entity ON audit_log (brand_id, entity, entity_id);

-- ------------------------------------------------------------------ platform log (Master Admin only)
-- Brands never see these rows; nobody can update or delete them.
CREATE TABLE platform_access_log (
  id          bigserial PRIMARY KEY,
  master_id   uuid NOT NULL REFERENCES users(id),
  brand_id    uuid NOT NULL REFERENCES brands(id),
  mode        text NOT NULL CHECK (mode IN ('read', 'write')),
  reason      text NOT NULL CHECK (length(reason) >= 3),
  detail      jsonb,
  at          timestamptz NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------------ row-level security
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['countries','units','memberships','role_assignments','menu_settings','audit_log'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY brand_wall ON %I USING (brand_id = app_brand() OR app_is_master()) WITH CHECK (brand_id = app_brand() OR app_is_master())', t);
  END LOOP;
END $$;

-- Brands: a session sees only its own brand row (and the Master Admin sees all).
ALTER TABLE brands ENABLE ROW LEVEL SECURITY;
ALTER TABLE brands FORCE ROW LEVEL SECURITY;
CREATE POLICY brand_wall ON brands USING (id = app_brand() OR app_is_master()) WITH CHECK (id = app_brand() OR app_is_master());

-- Roles: shared starting roles are readable by all; a brand's own roles only by that brand.
ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
CREATE POLICY roles_read ON roles FOR SELECT USING (brand_id IS NULL OR brand_id = app_brand() OR app_is_master());
CREATE POLICY roles_write ON roles FOR ALL USING (brand_id = app_brand() OR app_is_master()) WITH CHECK (brand_id = app_brand() OR app_is_master());

-- People: a session sees itself, the people in its brand, or everyone in master mode.
-- Sign-up creates the person before any brand exists, so inserts are allowed; updates are not cross-brand.
CREATE FUNCTION app_user() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
CREATE POLICY users_read ON users FOR SELECT USING (
  app_is_master() OR id = app_user() OR EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = users.id));
CREATE POLICY users_insert ON users FOR INSERT WITH CHECK (platform_role IS NULL OR app_is_master());
CREATE POLICY users_update ON users FOR UPDATE USING (
  app_is_master() OR id = app_user() OR EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = users.id))
  WITH CHECK (platform_role IS NULL OR app_is_master());

-- Brand groups: visible to their owner, to sessions inside one of their brands, and to master mode.
ALTER TABLE brand_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE brand_groups FORCE ROW LEVEL SECURITY;
CREATE POLICY groups_read ON brand_groups FOR SELECT USING (
  app_is_master() OR owner_user_id = app_user() OR EXISTS (SELECT 1 FROM brands b WHERE b.group_id = brand_groups.id));
CREATE POLICY groups_write ON brand_groups FOR ALL USING (app_is_master() OR owner_user_id = app_user())
  WITH CHECK (app_is_master() OR owner_user_id = app_user());

-- Platform log: only in master mode, insert and read only.
ALTER TABLE platform_access_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_access_log FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_read ON platform_access_log FOR SELECT USING (app_is_master());
CREATE POLICY platform_insert ON platform_access_log FOR INSERT WITH CHECK (app_is_master());

-- Append-only tables: no updates or deletes, for anyone.
CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS
  $$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER platform_log_append_only BEFORE UPDATE OR DELETE ON platform_access_log FOR EACH ROW EXECUTE FUNCTION refuse_change();

-- ------------------------------------------------------------------ starting data
INSERT INTO packages (id, name, position, features, limits) VALUES
  ('starter',  'Starter',  1, ARRAY['inbox','forms','ai_replies'],
     '{"users":3,"branches":1,"countries":1,"pipelines":1,"chat_accounts":1,"leads_per_month":100,"ai_replies_per_month":50}'),
  ('business', 'Business', 2, ARRAY['inbox','forms','ai_replies','sequences','zero_data_entry','translate','mascot_roster','own_branding','insights'],
     '{"users":10,"branches":1,"countries":1,"pipelines":5,"chat_accounts":3,"leads_per_month":2000,"ai_replies_per_month":1000,"insights_per_month":200}'),
  ('network',  'Network',  3, ARRAY['inbox','forms','ai_replies','sequences','zero_data_entry','translate','mascot_roster','own_branding','insights','branch_suggestion','handoff_timer','league_table','lead_protection','mascot_rotation','own_mascot','own_web_address'],
     '{"users":50,"branches":50,"countries":1,"pipelines":null,"chat_accounts":"per_branch","leads_per_month":20000,"ai_replies_per_month":10000}'),
  ('global',   'Global',   4, ARRAY['inbox','forms','ai_replies','sequences','zero_data_entry','translate','mascot_roster','own_branding','insights','branch_suggestion','handoff_timer','league_table','lead_protection','mascot_rotation','own_mascot','own_web_address','country_admins','hub_sign_in','brand_groups','separate_database'],
     '{"users":null,"branches":null,"countries":null,"pipelines":null,"chat_accounts":"per_branch","leads_per_month":null,"ai_replies_per_month":null}');

INSERT INTO roles (id, brand_id, name, permissions, sensitive) VALUES
  ('owner',      NULL, 'Brand owner',            ARRAY['*'], true),
  ('director',   NULL, 'Director',               ARRAY['*'], true),
  ('ops',        NULL, 'Operations coordinator', ARRAY['leads.view_all','leads.edit','leads.reassign','branches.manage','sequences.manage','reports.team'], false),
  ('admin',      NULL, 'Admin',                  ARRAY['users.manage','leads.view_all','data.cleanup','leads.import'], true),
  ('marketing',  NULL, 'Marketing & Ads',        ARRAY['sources.manage','leads.view_pipeline','reports.sources','insights.manage'], false),
  ('sales',      NULL, 'Sales Exec',             ARRAY['leads.view_own','leads.edit','messages.send','trials.book'], false),
  ('branch_admin', NULL, 'Branch admin',         ARRAY['leads.view_unit','leads.edit','messages.send','trials.book','trials.manage'], false),
  ('coach',      NULL, 'Coach',                  ARRAY['trials.own'], false),
  ('finance_invoice', NULL, 'Finance: invoicing', ARRAY['finance.invoice','prices.see'], true),
  ('finance_verify',  NULL, 'Finance: payments',  ARRAY['finance.verify','prices.see'], true);
