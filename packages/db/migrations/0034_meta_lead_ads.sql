-- 16 Dec 2026. Meta Instant Forms (lead ads) come straight into the CRM (decision 0012).
-- A brand connects its Facebook Pages once (Facebook Login for Business, in Settings → Lead sources); each
-- Instant Form on a Page is then given a pipeline, which makes it an ordinary lead source of kind
-- 'meta_lead_ads'. Meta calls our webhook when someone submits; we fetch the answers with the Page's token.

-- A connected Page. Its token is stored sealed with WHATSAPP_TOKEN_KEY (AES-256-GCM, in the app), never in
-- the clear. A Page belongs to one brand at a time.
CREATE TABLE meta_pages (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id      uuid NOT NULL REFERENCES brands(id),
  page_id       text NOT NULL CHECK (page_id ~ '^[0-9]{5,25}$'),
  name          text NOT NULL DEFAULT '',
  token_cipher  text CHECK (length(token_cipher) BETWEEN 20 AND 4000),
  status        text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'needs_reconnect', 'disconnected')),
  last_error    text,
  connected_by  uuid REFERENCES users(id),
  connected_at  timestamptz NOT NULL DEFAULT now(),
  last_lead_at  timestamptz,
  UNIQUE (brand_id, page_id),
  UNIQUE (brand_id, id)
);
CREATE UNIQUE INDEX meta_pages_one_brand ON meta_pages (page_id) WHERE status <> 'disconnected';
ALTER TABLE meta_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE meta_pages FORCE ROW LEVEL SECURITY;
CREATE POLICY brand_wall ON meta_pages USING (brand_id = app_brand() OR app_is_master()) WITH CHECK (brand_id = app_brand() OR app_is_master());

-- An Instant Form is a lead source: its pipeline, branch and owner role come from the source as usual.
ALTER TABLE lead_sources
  ADD COLUMN meta_page_id text CHECK (meta_page_id ~ '^[0-9]{5,25}$'),
  ADD COLUMN meta_form_id text CHECK (meta_form_id ~ '^[0-9]{5,25}$'),
  ADD CONSTRAINT lead_sources_meta_form CHECK (meta_form_id IS NULL OR kind = 'meta_lead_ads');
CREATE UNIQUE INDEX lead_sources_meta_form ON lead_sources (brand_id, meta_form_id) WHERE meta_form_id IS NOT NULL;

-- Every lead Meta tells us about, once (Meta resends; leadgen_id is unique). Fetched right away; a failure
-- is retried by the every-minute cron. A lead from a form with no pipeline yet waits as 'unmapped' and is
-- fetched when the form is given one, so nothing is lost.
CREATE TABLE meta_lead_events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id     uuid NOT NULL REFERENCES brands(id),
  page_id      text NOT NULL,
  form_id      text NOT NULL,
  leadgen_id   text NOT NULL CHECK (leadgen_id ~ '^[0-9]{5,25}$'),
  ad_id        text,
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'unmapped', 'done', 'failed')),
  tries        int NOT NULL DEFAULT 0,
  last_error   text,
  lead_id      uuid,
  received_at  timestamptz NOT NULL DEFAULT now(),
  next_try_at  timestamptz NOT NULL DEFAULT now(),
  done_at      timestamptz,
  UNIQUE (brand_id, leadgen_id),
  FOREIGN KEY (brand_id, lead_id) REFERENCES leads(brand_id, id)
);
CREATE INDEX meta_lead_events_due ON meta_lead_events (next_try_at) WHERE status = 'pending';
ALTER TABLE meta_lead_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE meta_lead_events FORCE ROW LEVEL SECURITY;
CREATE POLICY brand_wall ON meta_lead_events USING (brand_id = app_brand() OR app_is_master()) WITH CHECK (brand_id = app_brand() OR app_is_master());

-- The webhook arrives before any brand is chosen: this names only the brand of a connected Page.
CREATE FUNCTION brand_for_meta_page(p_page_id text) RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT p.brand_id FROM meta_pages p JOIN brands b ON b.id = p.brand_id
      WHERE p.page_id = p_page_id AND p.status <> 'disconnected' AND b.status <> 'closed' $$;
REVOKE ALL ON FUNCTION brand_for_meta_page(text) FROM PUBLIC;

-- The cron's retry list across brands: only which brand and event, nothing else.
CREATE FUNCTION meta_lead_events_due(p_now timestamptz) RETURNS TABLE (brand_id uuid, id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT e.brand_id, e.id FROM meta_lead_events e WHERE e.status = 'pending' AND e.next_try_at <= p_now ORDER BY e.next_try_at LIMIT 50 $$;
REVOKE ALL ON FUNCTION meta_lead_events_due(timestamptz) FROM PUBLIC;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT SELECT, INSERT, UPDATE ON meta_pages, meta_lead_events TO rakancode_crm_web;
    GRANT EXECUTE ON FUNCTION brand_for_meta_page(text), meta_lead_events_due(timestamptz) TO rakancode_crm_web;
  END IF;
END $$;
