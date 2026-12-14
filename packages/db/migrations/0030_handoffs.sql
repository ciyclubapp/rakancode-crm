-- 14 Dec 2026. Hand-offs (phase 5; decision 0010). Two kinds, one queue:
--   mika:   Mika handed a chat to a person (prices, a person asked for, an auto-responder…).
--   branch: someone passed a lead to a branch. A clock starts (brands.handoff_minutes, default 15). If nobody
--           at the branch takes it or replies in time, it moves to the next nearest branch, or back to HQ.
-- Status: waiting → taken (someone pressed "Take it") → done (a person replied, or pressed Done);
-- expired (a branch hand-off that ran out of time and moved on) or cancelled (the lead closed or moved).
CREATE TABLE handoffs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id      uuid NOT NULL REFERENCES brands(id),
  lead_id       uuid NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('mika', 'branch')),
  status        text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'taken', 'done', 'expired', 'cancelled')),
  conversation_id uuid,
  unit_id       uuid REFERENCES units(id),          -- branch hand-offs: the branch it went to
  from_unit_id  uuid REFERENCES units(id),
  handed_by     uuid REFERENCES memberships(id),    -- NULL for Mika and for automatic moves
  reason        text NOT NULL DEFAULT '' CHECK (length(reason) <= 300),
  attempt       smallint NOT NULL DEFAULT 1 CHECK (attempt BETWEEN 1 AND 50),
  due_at        timestamptz,                         -- branch hand-offs: when the clock runs out
  taken_by      uuid REFERENCES memberships(id),
  taken_at      timestamptz,
  closed_at     timestamptz,
  closed_by     uuid REFERENCES memberships(id),
  notify        uuid[] NOT NULL DEFAULT '{}',          -- who was alerted: they see the hand-off (and its lead) in their queue
  created_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (brand_id, lead_id) REFERENCES leads(brand_id, id),
  CHECK (kind <> 'branch' OR (unit_id IS NOT NULL AND due_at IS NOT NULL))
);
-- At most one open hand-off of each kind per lead.
CREATE UNIQUE INDEX handoffs_one_open ON handoffs (brand_id, lead_id, kind) WHERE status IN ('waiting', 'taken');
CREATE INDEX handoffs_queue ON handoffs (brand_id, status, created_at);
CREATE INDEX handoffs_due ON handoffs (due_at) WHERE status = 'waiting' AND kind = 'branch';
ALTER TABLE handoffs ENABLE ROW LEVEL SECURITY;
ALTER TABLE handoffs FORCE ROW LEVEL SECURITY;
CREATE POLICY brand_wall ON handoffs USING (brand_id = app_brand() OR app_is_master()) WITH CHECK (brand_id = app_brand() OR app_is_master());

-- Per-brand settings: the branch clock and how people are alerted (in the CRM always).
ALTER TABLE brands
  ADD COLUMN handoff_minutes smallint NOT NULL DEFAULT 15 CHECK (handoff_minutes BETWEEN 1 AND 1440),
  ADD COLUMN handoff_email boolean NOT NULL DEFAULT true,
  ADD COLUMN handoff_whatsapp boolean NOT NULL DEFAULT true;

-- Branch hand-offs whose clock ran out, across brands, for the timer job (it then works inside each brand).
CREATE FUNCTION handoffs_due(at timestamptz) RETURNS TABLE (brand_id uuid, id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT h.brand_id, h.id FROM handoffs h WHERE h.kind = 'branch' AND h.status = 'waiting' AND h.due_at <= at ORDER BY h.due_at LIMIT 200
$$;
REVOKE ALL ON FUNCTION handoffs_due(timestamptz) FROM PUBLIC;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT SELECT, INSERT, UPDATE ON handoffs TO rakancode_crm_web;
    GRANT EXECUTE ON FUNCTION handoffs_due(timestamptz) TO rakancode_crm_web;
  END IF;
END $$;

-- Hand-offs work for every package that has Mika's replies (the queue), and the branch clock comes with
-- the existing handoff_timer feature (Network and Global).
