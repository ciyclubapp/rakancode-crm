-- 15 Dec 2026. Branch league and lead protection (phase 5; decision 0011).

-- Who owned which lead, and at which branch, and when: kept by the database itself (a trigger on leads), so
-- every way a lead changes hands is recorded the same way. Append-only apart from closing the open row.
CREATE TABLE lead_ownership (
  id            bigserial PRIMARY KEY,
  brand_id      uuid NOT NULL REFERENCES brands(id),
  lead_id       uuid NOT NULL,
  membership_id uuid REFERENCES memberships(id),
  unit_id       uuid REFERENCES units(id),
  started_at    timestamptz NOT NULL DEFAULT now(),
  ended_at      timestamptz,
  FOREIGN KEY (brand_id, lead_id) REFERENCES leads(brand_id, id)
);
CREATE INDEX lead_ownership_lead ON lead_ownership (brand_id, lead_id, started_at);
CREATE UNIQUE INDEX lead_ownership_one_open ON lead_ownership (lead_id) WHERE ended_at IS NULL;
ALTER TABLE lead_ownership ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_ownership FORCE ROW LEVEL SECURITY;
CREATE POLICY brand_wall ON lead_ownership USING (brand_id = app_brand() OR app_is_master()) WITH CHECK (brand_id = app_brand() OR app_is_master());

CREATE FUNCTION record_lead_ownership() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.owner_membership_id IS NOT DISTINCT FROM OLD.owner_membership_id AND NEW.unit_id IS NOT DISTINCT FROM OLD.unit_id THEN
    RETURN NEW;
  END IF;
  UPDATE lead_ownership SET ended_at = now() WHERE lead_id = NEW.id AND ended_at IS NULL;
  INSERT INTO lead_ownership (brand_id, lead_id, membership_id, unit_id) VALUES (NEW.brand_id, NEW.id, NEW.owner_membership_id, NEW.unit_id);
  RETURN NEW;
END $$;
CREATE TRIGGER leads_ownership AFTER INSERT OR UPDATE OF owner_membership_id, unit_id ON leads FOR EACH ROW EXECUTE FUNCTION record_lead_ownership();

CREATE FUNCTION guard_lead_ownership() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.lead_id <> OLD.lead_id OR NEW.membership_id IS DISTINCT FROM OLD.membership_id OR NEW.unit_id IS DISTINCT FROM OLD.unit_id
     OR NEW.started_at <> OLD.started_at OR OLD.ended_at IS NOT NULL THEN
    RAISE EXCEPTION 'Lead ownership history can''t be changed';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER lead_ownership_guard BEFORE UPDATE OR DELETE ON lead_ownership FOR EACH ROW EXECUTE FUNCTION guard_lead_ownership();

-- Existing leads start their record now, from when they were created (a platform write, past the brand wall).
SELECT set_config('app.platform', 'master', true);
INSERT INTO lead_ownership (brand_id, lead_id, membership_id, unit_id, started_at)
  SELECT brand_id, id, owner_membership_id, unit_id, created_at FROM leads;

-- "Copy the winner": what the AI found the best branches do differently, kept so everyone can read it.
CREATE TABLE league_insights (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id    uuid NOT NULL REFERENCES brands(id),
  country_code text NOT NULL,
  days        smallint NOT NULL CHECK (days IN (7, 30, 90)),
  body        jsonb NOT NULL,
  created_by  uuid REFERENCES memberships(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX league_insights_latest ON league_insights (brand_id, country_code, created_at DESC);
ALTER TABLE league_insights ENABLE ROW LEVEL SECURITY;
ALTER TABLE league_insights FORCE ROW LEVEL SECURITY;
CREATE POLICY brand_wall ON league_insights USING (brand_id = app_brand() OR app_is_master()) WITH CHECK (brand_id = app_brand() OR app_is_master());

ALTER TABLE ai_usage DROP CONSTRAINT ai_usage_kind_check;
ALTER TABLE ai_usage ADD CONSTRAINT ai_usage_kind_check CHECK (kind IN ('draft', 'summary', 'insight', 'brief', 'autopilot', 'league'));

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT SELECT, INSERT, UPDATE ON lead_ownership TO rakancode_crm_web;
    GRANT USAGE ON SEQUENCE lead_ownership_id_seq TO rakancode_crm_web;
    GRANT SELECT, INSERT ON league_insights TO rakancode_crm_web;
  END IF;
END $$;
