-- 21 Dec 2026. Mika's first contact with new form leads (decision 0013).
-- A new lead from a website form or a Facebook Instant Form, in a pipeline with first contact switched on,
-- gets a WhatsApp message written by Mika within a minute (any time of day), from the pipeline's number.
-- No reply: a reminder after 1 day and after 3 days, then the lead is marked KIV after 5 days. Any reply,
-- a message from the team, or the lead being won or lost stops it.

ALTER TABLE pipelines ADD COLUMN first_contact boolean NOT NULL DEFAULT false;

-- KIV: no answer after Mika's message and two reminders. Cleared when the lead writes back.
ALTER TABLE leads ADD COLUMN kiv_at timestamptz;

CREATE TABLE lead_followups (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id            uuid NOT NULL REFERENCES brands(id),
  lead_id             uuid NOT NULL,
  -- 0 = first message due, 1 = first reminder due, 2 = second reminder due, 3 = KIV due.
  step                smallint NOT NULL DEFAULT 0 CHECK (step BETWEEN 0 AND 3),
  status              text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'replied', 'stopped', 'done', 'failed')),
  stop_reason         text,
  conversation_id     uuid,
  channel_account_id  uuid,
  next_at             timestamptz NOT NULL DEFAULT now(),
  tries               int NOT NULL DEFAULT 0,
  last_error          text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (brand_id, id),
  FOREIGN KEY (brand_id, lead_id) REFERENCES leads(brand_id, id)
);
CREATE UNIQUE INDEX lead_followups_one_active ON lead_followups (brand_id, lead_id) WHERE status = 'active';
CREATE INDEX lead_followups_due ON lead_followups (next_at) WHERE status = 'active';
ALTER TABLE lead_followups ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_followups FORCE ROW LEVEL SECURITY;
CREATE POLICY brand_wall ON lead_followups USING (brand_id = app_brand() OR app_is_master()) WITH CHECK (brand_id = app_brand() OR app_is_master());

-- The cron's list across brands: only which brand and which follow-up.
CREATE FUNCTION lead_followups_due(p_now timestamptz) RETURNS TABLE (brand_id uuid, id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT f.brand_id, f.id FROM lead_followups f JOIN brands b ON b.id = f.brand_id
      WHERE f.status = 'active' AND f.next_at <= p_now AND b.status <> 'closed' ORDER BY f.next_at LIMIT 40 $$;
REVOKE ALL ON FUNCTION lead_followups_due(timestamptz) FROM PUBLIC;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT SELECT, INSERT, UPDATE ON lead_followups TO rakancode_crm_web;
    GRANT EXECUTE ON FUNCTION lead_followups_due(timestamptz) TO rakancode_crm_web;
  END IF;
END $$;
