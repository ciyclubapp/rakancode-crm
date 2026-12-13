-- 13 Dec 2026. Each brand's own sign-in heading (shown on its web address); empty means the default,
-- "Sign in to CRM System".
ALTER TABLE brands ADD COLUMN sign_in_heading text CHECK (length(sign_in_heading) BETWEEN 2 AND 80 AND sign_in_heading !~ '[[:cntrl:]]');

DROP FUNCTION brand_look_for_host(text);
CREATE FUNCTION brand_look_for_host(p_host text)
  RETURNS TABLE (brand_id uuid, name text, logo text, accent_color text, favicon text, header_style text, name_font text, sign_in_heading text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT b.id, b.name, b.logo, b.accent_color, b.favicon, b.header_style, b.name_font, b.sign_in_heading
       FROM brand_web_addresses w JOIN brands b ON b.id = w.brand_id JOIN packages p ON p.id = b.package_id
      WHERE w.host = lower(p_host) AND b.status <> 'closed' AND 'own_web_address' = ANY (p.features) $$;
REVOKE ALL ON FUNCTION brand_look_for_host(text) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT EXECUTE ON FUNCTION brand_look_for_host(text) TO rakancode_crm_web;
  END IF;
END $$;
