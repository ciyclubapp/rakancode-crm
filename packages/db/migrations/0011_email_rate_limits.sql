-- 13 Dec 2026. Limits on emails people can trigger without being signed in (password resets for now),
-- kept in the database because the app runs as many separate copies on Cloudflare. Only hashes of the
-- email and of the network address are stored; rows older than a day are useless and can be deleted.
CREATE TABLE email_requests (
  id          bigserial PRIMARY KEY,
  kind        text NOT NULL CHECK (kind IN ('password_reset')),
  email_hash  text NOT NULL,
  ip_hash     text NOT NULL,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_requests_by_email ON email_requests (kind, email_hash, at);
CREATE INDEX email_requests_by_ip ON email_requests (kind, ip_hash, at);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    REVOKE ALL ON email_requests FROM rakancode_crm_web;
    GRANT SELECT, INSERT ON email_requests TO rakancode_crm_web;
    GRANT USAGE, SELECT ON SEQUENCE email_requests_id_seq TO rakancode_crm_web;
  END IF;
END $$;
