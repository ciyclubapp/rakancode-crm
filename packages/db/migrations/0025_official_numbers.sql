-- 14 Dec 2026. Brands connect official numbers themselves with Meta's "Connect WhatsApp" (Embedded Signup;
-- decision 0009). Meta gives a business token per WhatsApp Business Account (WABA). It is stored encrypted
-- with the Worker secret WHATSAPP_TOKEN_KEY (AES-256-GCM, in the app): the database only ever holds
-- ciphertext. The two-step verification PIN set when the number is registered is stored the same way.
CREATE TABLE waba_tokens (
  brand_id      uuid NOT NULL REFERENCES brands(id),
  waba_id       text NOT NULL CHECK (waba_id ~ '^[0-9]{5,25}$'),
  token_cipher  text NOT NULL CHECK (length(token_cipher) BETWEEN 20 AND 4000),
  business_id   text,
  connected_by  uuid REFERENCES users(id),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (brand_id, waba_id)
);
CREATE UNIQUE INDEX waba_tokens_one_brand ON waba_tokens (waba_id);
ALTER TABLE waba_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE waba_tokens FORCE ROW LEVEL SECURITY;
CREATE POLICY brand_wall ON waba_tokens USING (brand_id = app_brand() OR app_is_master()) WITH CHECK (brand_id = app_brand() OR app_is_master());

-- Who connected the number and how; the PIN (encrypted) so the number can be registered again.
ALTER TABLE channel_accounts
  ADD COLUMN connected_via text NOT NULL DEFAULT 'console' CHECK (connected_via IN ('console', 'embedded_signup', 'qr')),
  ADD COLUMN pin_cipher text CHECK (length(pin_cipher) <= 400);
SELECT set_config('app.platform', 'master', true);  -- the number guard: this is a platform change
UPDATE channel_accounts SET connected_via = 'qr' WHERE kind = 'whatsapp_linked';

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT SELECT, INSERT, UPDATE ON waba_tokens TO rakancode_crm_web;
  END IF;
END $$;
