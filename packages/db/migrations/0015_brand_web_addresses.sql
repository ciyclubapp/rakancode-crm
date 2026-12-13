-- 13 Dec 2026. A brand's own web addresses (e.g. crm.ciyclub.app). Pages before sign-in show that
-- brand's name, logo and colour, and signing in there opens that brand. Only the Master Admin adds or
-- removes addresses (the address must also point at this app in Cloudflare).
CREATE TABLE brand_web_addresses (
  host        text PRIMARY KEY CHECK (host ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$' AND length(host) <= 253),
  brand_id    uuid NOT NULL REFERENCES brands(id),
  created_by  uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX brand_web_addresses_brand ON brand_web_addresses (brand_id);

CREATE FUNCTION guard_brand_web_addresses() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT app_is_master() THEN
    RAISE EXCEPTION 'Only the platform owner can change a brand''s web addresses';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER brand_web_addresses_guard BEFORE INSERT OR UPDATE OR DELETE ON brand_web_addresses FOR EACH ROW EXECUTE FUNCTION guard_brand_web_addresses();

ALTER TABLE brand_web_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE brand_web_addresses FORCE ROW LEVEL SECURITY;
CREATE POLICY brand_wall ON brand_web_addresses USING (brand_id = app_brand() OR app_is_master()) WITH CHECK (brand_id = app_brand() OR app_is_master());

-- Before anyone signs in: the public look of the brand at this address (name, logo, colour only), if the
-- brand is open and its package includes its own web address.
CREATE FUNCTION brand_look_for_host(p_host text) RETURNS TABLE (brand_id uuid, name text, logo text, accent_color text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT b.id, b.name, b.logo, b.accent_color FROM brand_web_addresses w JOIN brands b ON b.id = w.brand_id JOIN packages p ON p.id = b.package_id
      WHERE w.host = lower(p_host) AND b.status <> 'closed' AND 'own_web_address' = ANY (p.features) $$;
REVOKE ALL ON FUNCTION brand_look_for_host(text) FROM PUBLIC;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT SELECT, INSERT, DELETE ON brand_web_addresses TO rakancode_crm_web;
    GRANT EXECUTE ON FUNCTION brand_look_for_host(text) TO rakancode_crm_web;
  END IF;
END $$;
