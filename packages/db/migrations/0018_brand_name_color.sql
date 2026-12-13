-- 13 Dec 2026. The colour of the brand name at the top (empty means the normal text colour).
ALTER TABLE brands ADD COLUMN name_color text CHECK (name_color ~ '^#[0-9A-F]{6}$');

DROP FUNCTION brand_look_for_host(text);
CREATE FUNCTION brand_look_for_host(p_host text)
  RETURNS TABLE (brand_id uuid, name text, logo text, accent_color text, favicon text, header_style text, name_font text, sign_in_heading text, name_color text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT b.id, b.name, b.logo, b.accent_color, b.favicon, b.header_style, b.name_font, b.sign_in_heading, b.name_color
       FROM brand_web_addresses w JOIN brands b ON b.id = w.brand_id JOIN packages p ON p.id = b.package_id
      WHERE w.host = lower(p_host) AND b.status <> 'closed' AND 'own_web_address' = ANY (p.features) $$;
REVOKE ALL ON FUNCTION brand_look_for_host(text) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT EXECUTE ON FUNCTION brand_look_for_host(text) TO rakancode_crm_web;
  END IF;
END $$;
