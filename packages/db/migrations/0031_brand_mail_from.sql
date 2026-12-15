-- 15 Dec 2026. A brand's own sending address (white label): e.g. no-reply@mail.ciyclub.app, so its emails
-- don't come from mail.rakancode.com. Set by the Master Admin only, after the domain is set up for sending
-- in Cloudflare Email Service and the address is allowed on the Worker's EMAIL binding. If sending from it
-- fails, the app falls back to Rakancode's address so the email still goes out.
ALTER TABLE brands ADD COLUMN mail_from text CHECK (mail_from IS NULL OR (mail_from ~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' AND length(mail_from) <= 120));

CREATE FUNCTION guard_brand_mail_from() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.mail_from IS DISTINCT FROM OLD.mail_from AND NOT app_is_master() THEN
    RAISE EXCEPTION 'Only the Master Admin can change a brand''s sending address';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER brands_mail_from_guard BEFORE UPDATE OF mail_from ON brands FOR EACH ROW EXECUTE FUNCTION guard_brand_mail_from();
