-- 13 Dec 2026. Phase 4: Mika, first release.
-- Mika drafts WhatsApp replies that a person sends (no automatic replies yet), keeps a summary, a next
-- step and a hot / warm / cold score on each lead, writes each person's 8:30 morning brief and answers
-- questions about the leads (Mika Insights). Every AI call is counted in ai_usage; prices and grants are
-- never written by Mika (a guard in code holds back any reply that mentions them).

-- The brand's own clock: the morning brief goes out at 8:30 there.
ALTER TABLE brands ADD COLUMN time_zone text NOT NULL DEFAULT 'Asia/Kuala_Lumpur' CHECK (length(time_zone) BETWEEN 3 AND 60);

-- What Mika should know: one text for the whole brand, and one per pipeline (each WhatsApp number feeds
-- one pipeline, so B2B and parents get their own tone and facts).
CREATE TABLE mika_instructions (
  brand_id     uuid NOT NULL REFERENCES brands(id),
  pipeline_id  uuid,                                           -- NULL = the whole brand
  text         text NOT NULL DEFAULT '' CHECK (length(text) <= 8000),
  updated_by   uuid REFERENCES users(id),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (brand_id, pipeline_id) REFERENCES pipelines(brand_id, id)
);
CREATE UNIQUE INDEX mika_instructions_one ON mika_instructions (brand_id, coalesce(pipeline_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- Mika's view of each lead: summary, next step and score, with when it was written.
CREATE TABLE lead_ai (
  brand_id       uuid NOT NULL REFERENCES brands(id),
  lead_id        uuid NOT NULL,
  summary        text NOT NULL DEFAULT '' CHECK (length(summary) <= 2000),
  next_step      text NOT NULL DEFAULT '' CHECK (length(next_step) <= 500),
  score          text CHECK (score IN ('hot', 'warm', 'cold')),
  score_reason   text NOT NULL DEFAULT '' CHECK (length(score_reason) <= 500),
  messages_seen  int NOT NULL DEFAULT 0,                       -- how many chat messages it was based on
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (brand_id, lead_id),
  FOREIGN KEY (brand_id, lead_id) REFERENCES leads(brand_id, id)
);
CREATE INDEX lead_ai_hot ON lead_ai (brand_id, score);

-- Every AI call, for package limits and cost. Append-only.
CREATE TABLE ai_usage (
  id             bigserial PRIMARY KEY,
  brand_id       uuid NOT NULL REFERENCES brands(id),
  kind           text NOT NULL CHECK (kind IN ('draft', 'summary', 'insight', 'brief')),
  membership_id  uuid REFERENCES memberships(id),
  model          text NOT NULL DEFAULT '',
  input_tokens   int NOT NULL DEFAULT 0,
  output_tokens  int NOT NULL DEFAULT 0,
  held_back      boolean NOT NULL DEFAULT false,               -- the money / grant guard stopped the text
  at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_usage_month ON ai_usage (brand_id, kind, at);
CREATE TRIGGER ai_usage_append_only BEFORE UPDATE OR DELETE ON ai_usage FOR EACH ROW EXECUTE FUNCTION refuse_change();

-- A message sent from a Mika draft: 'as_is' or 'edited' by the person who sent it.
ALTER TABLE messages ADD COLUMN mika_draft text CHECK (mika_draft IN ('as_is', 'edited'));

-- The morning brief: each person can switch theirs off; one brief per person per day.
ALTER TABLE memberships ADD COLUMN morning_brief boolean NOT NULL DEFAULT true;
CREATE TABLE brief_runs (
  brand_id       uuid NOT NULL REFERENCES brands(id),
  membership_id  uuid NOT NULL REFERENCES memberships(id),
  day            date NOT NULL,
  status         text NOT NULL CHECK (status IN ('sent', 'empty', 'failed')),
  detail         text,
  at             timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (membership_id, day)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['mika_instructions','lead_ai','ai_usage','brief_runs'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY brand_wall ON %I USING (brand_id = app_brand() OR app_is_master()) WITH CHECK (brand_id = app_brand() OR app_is_master())', t);
  END LOOP;
END $$;

-- The 8:30 run starts before anyone is signed in: it asks, across brands, who is due a brief right now
-- (it is 8:xx in their brand's time zone, the brief is on, the package has Mika). It learns only ids.
CREATE FUNCTION brief_due(p_at timestamptz)
  RETURNS TABLE (brand_id uuid, user_id uuid, membership_id uuid, local_day date)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT b.id, m.user_id, m.id, (p_at AT TIME ZONE b.time_zone)::date
       FROM brands b
       JOIN packages p ON p.id = b.package_id
       JOIN memberships m ON m.brand_id = b.id AND m.active AND m.morning_brief
      WHERE b.status IN ('trial', 'active')
        AND 'ai_replies' = ANY (p.features)
        AND extract(hour FROM p_at AT TIME ZONE b.time_zone) = 8
        AND NOT EXISTS (SELECT 1 FROM brief_runs r WHERE r.membership_id = m.id AND r.day = (p_at AT TIME ZONE b.time_zone)::date) $$;
REVOKE ALL ON FUNCTION brief_due(timestamptz) FROM PUBLIC;

-- Editing Mika's instructions is its own (sensitive) permission; owners, Super Admins and directors (*) have it anyway; managers get it too.
UPDATE roles SET permissions = permissions || ARRAY['mika.manage']
 WHERE brand_id IS NULL AND id = 'manager' AND NOT ('mika.manage' = ANY (permissions));

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT SELECT, INSERT, UPDATE ON mika_instructions, lead_ai TO rakancode_crm_web;
    GRANT SELECT, INSERT ON ai_usage, brief_runs TO rakancode_crm_web;
    GRANT UPDATE ON brief_runs TO rakancode_crm_web;
    REVOKE UPDATE, DELETE ON ai_usage FROM rakancode_crm_web;
    GRANT USAGE, SELECT ON SEQUENCE ai_usage_id_seq TO rakancode_crm_web;
    GRANT EXECUTE ON FUNCTION brief_due(timestamptz) TO rakancode_crm_web;
  END IF;
END $$;
