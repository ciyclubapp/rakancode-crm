-- WhatsApp, official Cloud API, 13 Dec 2026 (Phase 3). One Meta app (Rakancode CRM) serves every brand:
-- each connected number belongs to one brand, and Meta's webhook says which number a message is for.

CREATE TABLE channel_accounts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id         uuid NOT NULL REFERENCES brands(id),
  kind             text NOT NULL CHECK (kind IN ('whatsapp_cloud')),
  display_name     text NOT NULL,
  phone            text NOT NULL CHECK (phone ~ '^[0-9]{8,15}$'),     -- the business number, digits with country code
  phone_number_id  text NOT NULL UNIQUE,                               -- Meta's id for the number (routes webhooks)
  waba_id          text NOT NULL,                                       -- WhatsApp Business Account (templates live here)
  source_id        uuid,                                                -- new contacts become leads through this source
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'disconnected')),
  connected_by     uuid REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (brand_id, id),
  FOREIGN KEY (brand_id, source_id) REFERENCES lead_sources(brand_id, id)
);

-- One conversation per contact per number. The 24-hour window runs from the contact's last message.
CREATE TABLE conversations (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id          uuid NOT NULL REFERENCES brands(id),
  channel_account_id uuid NOT NULL,
  contact_phone     text NOT NULL CHECK (contact_phone ~ '^[0-9]{8,15}$'),
  contact_name      text,
  lead_id           uuid,
  last_message_at   timestamptz NOT NULL DEFAULT now(),
  last_inbound_at   timestamptz,
  last_preview      text NOT NULL DEFAULT '',
  unread            int NOT NULL DEFAULT 0,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (channel_account_id, contact_phone),
  UNIQUE (brand_id, id),
  FOREIGN KEY (brand_id, channel_account_id) REFERENCES channel_accounts(brand_id, id),
  FOREIGN KEY (brand_id, lead_id) REFERENCES leads(brand_id, id)
);
CREATE INDEX conversations_recent ON conversations (brand_id, last_message_at DESC);

CREATE TABLE messages (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id         uuid NOT NULL REFERENCES brands(id),
  conversation_id  uuid NOT NULL,
  direction        text NOT NULL CHECK (direction IN ('in', 'out')),
  type             text NOT NULL,                      -- text, template, image, audio, document, location, ...
  body             text NOT NULL DEFAULT '',
  template_name    text,
  payload          jsonb,                              -- what Meta sent us, or what we sent (no tokens)
  wa_message_id    text UNIQUE,                        -- Meta's id: makes repeated webhooks harmless
  status           text NOT NULL CHECK (status IN ('received', 'sending', 'sent', 'delivered', 'read', 'failed')),
  error            text,
  sent_by          uuid REFERENCES memberships(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  status_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (brand_id, id),
  FOREIGN KEY (brand_id, conversation_id) REFERENCES conversations(brand_id, id)
);
CREATE INDEX messages_thread ON messages (brand_id, conversation_id, created_at);

-- Numbers are connected, paused and disconnected only in Master Admin mode (later also by Embedded Signup,
-- through the same mode). Brands only read them.
CREATE FUNCTION guard_channel_accounts() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT app_is_master() THEN
    RAISE EXCEPTION 'Only the platform owner can connect or change a WhatsApp number';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER channel_accounts_guard BEFORE INSERT OR UPDATE ON channel_accounts FOR EACH ROW EXECUTE FUNCTION guard_channel_accounts();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['channel_accounts','conversations','messages'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY brand_wall ON %I USING (brand_id = app_brand() OR app_is_master()) WITH CHECK (brand_id = app_brand() OR app_is_master())', t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT SELECT, INSERT, UPDATE ON channel_accounts TO rakancode_crm_web;   -- the trigger below keeps writes to Master Admin mode
    REVOKE DELETE ON channel_accounts FROM rakancode_crm_web;
    GRANT SELECT, INSERT, UPDATE ON conversations, messages TO rakancode_crm_web;
    REVOKE DELETE ON conversations, messages FROM rakancode_crm_web;     -- message history is never deleted from the app
  END IF;
END $$;

-- Webhooks arrive before any brand is chosen. Like source_for_link: returns only the brand and account
-- for an active number, nothing else.
CREATE FUNCTION channel_for_phone_number_id(p_id text) RETURNS TABLE (channel_account_id uuid, brand_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT c.id, c.brand_id FROM channel_accounts c JOIN brands b ON b.id = c.brand_id
      WHERE c.phone_number_id = p_id AND c.status = 'active' AND b.status <> 'closed' $$;
REVOKE ALL ON FUNCTION channel_for_phone_number_id(text) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT EXECUTE ON FUNCTION channel_for_phone_number_id(text) TO rakancode_crm_web;
  END IF;
END $$;

-- Status updates (delivered, read) name only Meta's message id; this finds the brand for it.
CREATE FUNCTION brand_for_wa_message(p_wa_id text) RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT m.brand_id FROM messages m WHERE m.wa_message_id = p_wa_id $$;
REVOKE ALL ON FUNCTION brand_for_wa_message(text) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT EXECUTE ON FUNCTION brand_for_wa_message(text) TO rakancode_crm_web;
  END IF;
END $$;

-- Managers send messages too (Sales and Branch managers already can).
UPDATE roles SET permissions = array_append(permissions, 'messages.send') WHERE id = 'manager' AND NOT ('messages.send' = ANY(permissions));
