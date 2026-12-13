-- 13 Dec 2026. WhatsApp numbers linked by QR (decision 0009). A number is either on Meta's official Cloud
-- API ('whatsapp_cloud') or linked as a device through the Rakancode gateway ('whatsapp_linked', the
-- unofficial method a brand chooses at its own risk). The gateway reports the link's state; HQ is alerted
-- when a number needs scanning again.

ALTER TABLE channel_accounts DROP CONSTRAINT channel_accounts_kind_check;
ALTER TABLE channel_accounts ADD CONSTRAINT channel_accounts_kind_check CHECK (kind IN ('whatsapp_cloud', 'whatsapp_linked'));
ALTER TABLE channel_accounts ALTER COLUMN phone_number_id DROP NOT NULL, ALTER COLUMN waba_id DROP NOT NULL;
ALTER TABLE channel_accounts ADD CONSTRAINT channel_accounts_cloud_ids
  CHECK (kind <> 'whatsapp_cloud' OR (phone_number_id IS NOT NULL AND waba_id IS NOT NULL));
ALTER TABLE channel_accounts
  ADD COLUMN link_state      text CHECK (link_state IN ('pairing', 'linked', 'connected', 'disconnected', 'logged_out', 'banned', 'wrong_number', 'error', 'unlinked')),
  ADD COLUMN link_detail     text CHECK (length(link_detail) <= 500),
  ADD COLUMN link_state_at   timestamptz,
  ADD COLUMN link_alerted_at timestamptz;
ALTER TABLE channel_accounts ADD CONSTRAINT channel_accounts_link_state_kind CHECK (kind = 'whatsapp_linked' OR link_state IS NULL);

-- A number is linked to one brand at a time. (The app also refuses to link a number that is live on the
-- official Cloud API anywhere.)
CREATE UNIQUE INDEX channel_accounts_one_linked_phone ON channel_accounts (phone) WHERE kind = 'whatsapp_linked' AND status <> 'disconnected';

-- Numbers that must never be linked by QR (Meta Verified and other official numbers). Platform-wide;
-- only the Master Admin reads or changes it.
CREATE TABLE never_link_numbers (
  phone     text PRIMARY KEY CHECK (phone ~ '^[0-9]{8,15}$'),
  reason    text NOT NULL CHECK (length(reason) BETWEEN 3 AND 200),
  added_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE never_link_numbers ENABLE ROW LEVEL SECURITY;
ALTER TABLE never_link_numbers FORCE ROW LEVEL SECURITY;
CREATE POLICY master_only ON never_link_numbers USING (app_is_master()) WITH CHECK (app_is_master());
INSERT INTO never_link_numbers (phone, reason) VALUES ('601156652055', 'CIY.Club Meta Verified number: official Cloud API only');

-- The guard: numbers are still added and changed only in Master Admin mode, except the link state, which
-- the gateway's reports update inside the brand. A linked number is never one on the never-link list.
CREATE OR REPLACE FUNCTION guard_channel_accounts() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  link_cols text[] := ARRAY['link_state', 'link_detail', 'link_state_at', 'link_alerted_at'];
BEGIN
  IF NEW.kind = 'whatsapp_linked' AND EXISTS (SELECT 1 FROM never_link_numbers_check(NEW.phone)) THEN
    RAISE EXCEPTION 'This number must never be linked by QR';
  END IF;
  IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - link_cols) = (to_jsonb(OLD) - link_cols) THEN
    RETURN NEW;
  END IF;
  IF NOT app_is_master() THEN
    RAISE EXCEPTION 'Only the platform owner can connect or change a WhatsApp number';
  END IF;
  RETURN NEW;
END $$;

-- Readable by the guard whatever the session (the list itself stays master-only).
CREATE FUNCTION never_link_numbers_check(p_phone text) RETURNS SETOF text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT phone FROM never_link_numbers WHERE phone = p_phone $$;
REVOKE ALL ON FUNCTION never_link_numbers_check(text) FROM PUBLIC;

-- Gateway reports arrive before any brand is chosen: the brand and phone of a linked number, nothing else.
CREATE FUNCTION linked_account(p_id uuid) RETURNS TABLE (brand_id uuid, phone text, status text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT c.brand_id, c.phone, c.status FROM channel_accounts c JOIN brands b ON b.id = c.brand_id
      WHERE c.id = p_id AND c.kind = 'whatsapp_linked' AND b.status <> 'closed' $$;
REVOKE ALL ON FUNCTION linked_account(uuid) FROM PUBLIC;

-- The 5-minute check: linked numbers that have been down for 10 minutes and nobody was told yet.
-- (link_alerted_at is cleared when the number connects again, so each outage alerts once.)
CREATE FUNCTION linked_alerts_due() RETURNS TABLE (id uuid, brand_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT c.id, c.brand_id FROM channel_accounts c
      WHERE c.kind = 'whatsapp_linked' AND c.status = 'active'
        AND c.link_state IN ('disconnected', 'error') AND c.link_state_at < now() - interval '10 minutes'
        AND c.link_alerted_at IS NULL $$;
REVOKE ALL ON FUNCTION linked_alerts_due() FROM PUBLIC;

-- Alerts go to the platform's Master Admins too: their names and emails only.
CREATE FUNCTION platform_master_emails() RETURNS TABLE (email text, name text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT email, name FROM users WHERE platform_role = 'master' $$;
REVOKE ALL ON FUNCTION platform_master_emails() FROM PUBLIC;

-- Linking by QR comes with the Business package and above.
UPDATE packages SET features = array_append(features, 'linked_numbers')
 WHERE id IN ('business', 'network', 'global') AND NOT ('linked_numbers' = ANY (features));

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT SELECT, INSERT, DELETE ON never_link_numbers TO rakancode_crm_web;
    GRANT EXECUTE ON FUNCTION never_link_numbers_check(text), linked_account(uuid), linked_alerts_due(), platform_master_emails() TO rakancode_crm_web;
  END IF;
END $$;

-- The gateway's own database role and schema (WhatsApp login keys, its outbox). It sees nothing of the CRM:
-- no grants on public tables, and its default schema is its own. Sign-in is switched on by a person with a
-- password they generate (docs/setup/staging.md); this migration never sets one.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_gateway') THEN
    CREATE ROLE rakancode_gateway NOLOGIN NOBYPASSRLS;
  END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS whatsmeow;
GRANT USAGE, CREATE ON SCHEMA whatsmeow TO rakancode_gateway;
ALTER ROLE rakancode_gateway SET search_path = whatsmeow;
