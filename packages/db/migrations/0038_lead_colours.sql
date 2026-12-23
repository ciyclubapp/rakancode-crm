-- 23 Dec 2026. Lead colours (decision 0014): when a lead counts as late, in the brand's own working hours.
ALTER TABLE brands ADD COLUMN lead_late_hours smallint NOT NULL DEFAULT 3 CHECK (lead_late_hours BETWEEN 1 AND 72);
ALTER TABLE brands ADD COLUMN work_start smallint NOT NULL DEFAULT 570 CHECK (work_start BETWEEN 0 AND 1439);  -- minutes after midnight, brand time zone
ALTER TABLE brands ADD COLUMN work_end smallint NOT NULL DEFAULT 1050 CHECK (work_end BETWEEN 1 AND 1440);
ALTER TABLE brands ADD COLUMN work_days smallint[] NOT NULL DEFAULT '{1,2,3,4,5}' CHECK (cardinality(work_days) BETWEEN 1 AND 7);  -- 0 = Sunday
ALTER TABLE brands ADD CONSTRAINT brands_work_hours CHECK (work_start < work_end);

CREATE TABLE brand_holidays (
  brand_id uuid NOT NULL REFERENCES brands(id),
  day      date NOT NULL,
  name     text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  PRIMARY KEY (brand_id, day)
);
ALTER TABLE brand_holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE brand_holidays FORCE ROW LEVEL SECURITY;
CREATE POLICY brand_wall ON brand_holidays USING (brand_id = app_brand() OR app_is_master()) WITH CHECK (brand_id = app_brand() OR app_is_master());

-- The colours look up each lead's chats.
CREATE INDEX conversations_by_lead ON conversations (brand_id, lead_id) WHERE lead_id IS NOT NULL;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON brand_holidays TO rakancode_crm_web;
  END IF;
END $$;
