-- 14 Dec 2026. Brands manage their own WhatsApp numbers (decision 0009, "Who connects numbers"): people with
-- "Manage WhatsApp numbers" (owner, Super Admins, Directors by default) add, link and unlink numbers in their
-- brand's Settings. The app checks the permission, then marks the transaction with app.number_admin = the
-- brand's id; the guard accepts that for this brand only (the brand wall still applies). The Master Admin
-- keeps working in Master Admin mode. A never-link number is refused either way.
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
  IF app_is_master() THEN
    RETURN NEW;
  END IF;
  IF coalesce(current_setting('app.number_admin', true), '') = NEW.brand_id::text
     AND (TG_OP = 'INSERT' OR OLD.brand_id = NEW.brand_id) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Only someone allowed to manage WhatsApp numbers can connect or change one';
END $$;

-- Directors get the new permission through "*"; nobody else by default.

-- Is a phone already live somewhere on the platform (any brand)? Only the kind, nothing else.
CREATE FUNCTION phone_in_use(p_phone text) RETURNS TABLE (kind text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT kind FROM channel_accounts WHERE phone = p_phone AND status <> 'disconnected' ORDER BY kind LIMIT 1 $$;
REVOKE ALL ON FUNCTION phone_in_use(text) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT EXECUTE ON FUNCTION phone_in_use(text) TO rakancode_crm_web;
  END IF;
END $$;
