-- 13 Dec 2026. WhatsApp usernames. A person who adopts a WhatsApp username may reach a business without
-- showing their phone number; Meta then identifies them by a business-scoped user ID (BSUID, e.g.
-- "MY.13491208655302741918"), which is always sent alongside or instead of the phone number.
-- Leads and conversations can now be known by that ID alone.

-- Country code, a period, then letters and digits (Meta allows up to 128; parent IDs add a segment).
CREATE FUNCTION is_wa_user_id(v text) RETURNS boolean LANGUAGE sql IMMUTABLE AS
  $$ SELECT v ~ '^[A-Z]{2}(\.[A-Z]{2,5})?\.[A-Za-z0-9]{1,128}$' $$;

ALTER TABLE leads
  ADD COLUMN whatsapp_user_id  text CHECK (is_wa_user_id(whatsapp_user_id)),
  ADD COLUMN whatsapp_username text CHECK (length(whatsapp_username) <= 100);
ALTER TABLE leads DROP CONSTRAINT leads_check;
ALTER TABLE leads ADD CONSTRAINT leads_contact_check CHECK (phone IS NOT NULL OR email IS NOT NULL OR whatsapp_user_id IS NOT NULL);
CREATE UNIQUE INDEX one_open_lead_per_wa_user ON leads (brand_id, pipeline_id, whatsapp_user_id) WHERE outcome = 'open' AND whatsapp_user_id IS NOT NULL;

ALTER TABLE conversations
  ADD COLUMN contact_user_id  text CHECK (is_wa_user_id(contact_user_id)),
  ADD COLUMN contact_username text CHECK (length(contact_username) <= 100),
  ALTER COLUMN contact_phone DROP NOT NULL;
ALTER TABLE conversations ADD CONSTRAINT conversations_contact_check CHECK (contact_phone IS NOT NULL OR contact_user_id IS NOT NULL);
ALTER TABLE conversations ADD CONSTRAINT conversations_channel_user_key UNIQUE (channel_account_id, contact_user_id);
