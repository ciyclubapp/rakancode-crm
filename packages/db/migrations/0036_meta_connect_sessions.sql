-- 21 Dec 2026. "Connect Facebook Pages" lets the person choose which Pages to connect (decision 0012).
-- Facebook shares every Page the person manages (a brand can have dozens). The Pages it shared wait here, sealed
-- (names and Page tokens, AES-256-GCM with WHATSAPP_TOKEN_KEY), for at most 30 minutes while the person ticks the
-- ones to connect. Nothing is connected or subscribed until they do. Only the person who started it can use it.
CREATE TABLE meta_connect_sessions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id       uuid NOT NULL REFERENCES brands(id),
  user_id        uuid NOT NULL REFERENCES users(id),
  payload_cipher text NOT NULL CHECK (length(payload_cipher) BETWEEN 20 AND 400000),
  expires_at     timestamptz NOT NULL DEFAULT now() + interval '30 minutes',
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX meta_connect_sessions_expiry ON meta_connect_sessions (expires_at);
ALTER TABLE meta_connect_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE meta_connect_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY brand_wall ON meta_connect_sessions USING (brand_id = app_brand() OR app_is_master()) WITH CHECK (brand_id = app_brand() OR app_is_master());

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT SELECT, INSERT, DELETE ON meta_connect_sessions TO rakancode_crm_web;
  END IF;
END $$;
