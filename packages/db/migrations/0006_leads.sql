-- Leads, 12 Dec 2026 (Phase 2). Everything here belongs to a brand and sits behind the brand wall.
-- Pipelines, their stages and their extra fields are data per brand, so each brand shapes its own;
-- CIY.Club's licensing, parents and coach pipelines are a template in packages/core.

CREATE TABLE pipelines (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id    uuid NOT NULL REFERENCES brands(id),
  key         text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{0,30}$'),   -- e.g. b2b, b2c, coach
  name        text NOT NULL,
  position    int  NOT NULL DEFAULT 1,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (brand_id, key),
  UNIQUE (brand_id, id)
);

CREATE TABLE stages (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id         uuid NOT NULL REFERENCES brands(id),
  pipeline_id      uuid NOT NULL,
  key              text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{0,40}$'),
  name             text NOT NULL,
  position         int  NOT NULL,
  owner_role       text,                                  -- who normally handles leads at this stage
  required_fields  text[] NOT NULL DEFAULT '{}',          -- field keys that must be filled to enter it
  outcome          text NOT NULL DEFAULT 'open' CHECK (outcome IN ('open', 'won', 'lost')),
  UNIQUE (pipeline_id, key),
  UNIQUE (brand_id, id),
  FOREIGN KEY (brand_id, pipeline_id) REFERENCES pipelines(brand_id, id)
);

CREATE TABLE pipeline_fields (
  brand_id     uuid NOT NULL REFERENCES brands(id),
  pipeline_id  uuid NOT NULL,
  key          text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{0,40}$'),
  label        text NOT NULL,
  type         text NOT NULL DEFAULT 'text' CHECK (type IN ('text', 'number', 'date', 'choice', 'file', 'money')),
  choices      text[] NOT NULL DEFAULT '{}',
  sensitive    boolean NOT NULL DEFAULT false,            -- e.g. proposal amounts: only roles with prices.see
  position     int NOT NULL DEFAULT 1,
  PRIMARY KEY (pipeline_id, key),
  FOREIGN KEY (brand_id, pipeline_id) REFERENCES pipelines(brand_id, id)
);

-- Where leads come from. A form source gets a secret link: only its hash is stored.
CREATE TABLE lead_sources (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id         uuid NOT NULL REFERENCES brands(id),
  key              text NOT NULL CHECK (key ~ '^[a-z0-9][a-z0-9-]{0,60}$'),
  name             text NOT NULL,
  kind             text NOT NULL CHECK (kind IN ('form', 'meta_lead_ads', 'import', 'manual', 'chat')),
  pipeline_id      uuid NOT NULL,
  country_code     text,                                  -- default country for leads with no country
  unit_id          uuid,                                  -- send straight to this branch, if set
  owner_role       text,                                  -- otherwise to someone with this role
  site             text,                                  -- e.g. business.ciyclub.com.my (for people, not for routing)
  link_hash        text UNIQUE,                           -- sha-256 hex of the secret link token
  link_hint        text,                                  -- last 4 characters, to recognise a link
  link_created_at  timestamptz,
  link_created_by  uuid REFERENCES users(id),
  active           boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (brand_id, key),
  UNIQUE (brand_id, id),
  FOREIGN KEY (brand_id, pipeline_id) REFERENCES pipelines(brand_id, id),
  FOREIGN KEY (brand_id, country_code) REFERENCES countries(brand_id, code)
);

CREATE TABLE leads (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id             uuid NOT NULL REFERENCES brands(id),
  pipeline_id          uuid NOT NULL,
  stage_id             uuid NOT NULL,
  country_code         text NOT NULL,
  unit_id              uuid REFERENCES units(id),
  owner_membership_id  uuid REFERENCES memberships(id),
  source_id            uuid,
  name                 text NOT NULL DEFAULT '',
  phone                text CHECK (phone ~ '^[0-9]{8,15}$'),        -- digits with country code
  email                text CHECK (email = lower(email)),
  fields               jsonb NOT NULL DEFAULT '{}',
  outcome              text NOT NULL DEFAULT 'open' CHECK (outcome IN ('open', 'won', 'lost')),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  last_activity_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (phone IS NOT NULL OR email IS NOT NULL),
  UNIQUE (brand_id, id),
  FOREIGN KEY (brand_id, pipeline_id) REFERENCES pipelines(brand_id, id),
  FOREIGN KEY (brand_id, stage_id) REFERENCES stages(brand_id, id),
  FOREIGN KEY (brand_id, country_code) REFERENCES countries(brand_id, code),
  FOREIGN KEY (brand_id, source_id) REFERENCES lead_sources(brand_id, id)
);
-- One open lead per person per pipeline: a second enquiry joins the first instead of making a copy.
CREATE UNIQUE INDEX one_open_lead_per_phone ON leads (brand_id, pipeline_id, phone) WHERE outcome = 'open' AND phone IS NOT NULL;
CREATE UNIQUE INDEX one_open_lead_per_email ON leads (brand_id, pipeline_id, email) WHERE outcome = 'open' AND email IS NOT NULL;
CREATE INDEX leads_board ON leads (brand_id, pipeline_id, stage_id, last_activity_at DESC);
CREATE INDEX leads_owner ON leads (brand_id, owner_membership_id) WHERE outcome = 'open';

-- The lead's own timeline: arrivals, repeat enquiries, stage moves, notes. Append-only.
CREATE TABLE lead_events (
  id          bigserial PRIMARY KEY,
  brand_id    uuid NOT NULL REFERENCES brands(id),
  lead_id     uuid NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('arrived', 'repeat_enquiry', 'stage', 'owner', 'note', 'field', 'outcome')),
  actor_type  text NOT NULL CHECK (actor_type IN ('user', 'ai', 'system', 'platform')),
  actor_id    text,
  data        jsonb NOT NULL DEFAULT '{}',
  at          timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (brand_id, lead_id) REFERENCES leads(brand_id, id)
);
CREATE INDEX lead_events_by_lead ON lead_events (brand_id, lead_id, at);
CREATE TRIGGER lead_events_append_only BEFORE UPDATE OR DELETE ON lead_events FOR EACH ROW EXECUTE FUNCTION refuse_change();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pipelines','stages','pipeline_fields','lead_sources','leads','lead_events'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY brand_wall ON %I USING (brand_id = app_brand() OR app_is_master()) WITH CHECK (brand_id = app_brand() OR app_is_master())', t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON pipelines, stages, pipeline_fields, lead_sources, leads TO rakancode_crm_web;
    GRANT SELECT, INSERT ON lead_events TO rakancode_crm_web;
    REVOKE UPDATE, DELETE ON lead_events FROM rakancode_crm_web;
    GRANT USAGE, SELECT ON SEQUENCE lead_events_id_seq TO rakancode_crm_web;
  END IF;
END $$;

-- Intake by secret link happens before anyone is signed in: the link itself names the brand. This
-- function, owned by the migration role, looks up only the source a token's hash belongs to and
-- returns its brand, so the request can then work inside that brand's wall. It reveals nothing else.
CREATE FUNCTION source_for_link(p_hash text) RETURNS TABLE (source_id uuid, brand_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT s.id, s.brand_id FROM lead_sources s WHERE s.link_hash = p_hash AND s.active $$;
REVOKE ALL ON FUNCTION source_for_link(text) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT EXECUTE ON FUNCTION source_for_link(text) TO rakancode_crm_web;
  END IF;
END $$;
