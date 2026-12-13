-- 13 Dec 2026. More of the brand's look: its browser icon, how the header shows the brand (name, logo or
-- both) and the font of the brand name.
ALTER TABLE brands
  ADD COLUMN favicon      text CHECK (favicon IS NULL OR (favicon ~ '^data:image/png;base64,[A-Za-z0-9+/=]+$' AND length(favicon) <= 60000)),
  ADD COLUMN header_style text NOT NULL DEFAULT 'both' CHECK (header_style IN ('both', 'logo', 'name')),
  ADD COLUMN name_font    text CHECK (name_font ~ '^[A-Za-z0-9 ]{2,40}$');

-- The public look before sign-in now includes these too.
DROP FUNCTION brand_look_for_host(text);
CREATE FUNCTION brand_look_for_host(p_host text)
  RETURNS TABLE (brand_id uuid, name text, logo text, accent_color text, favicon text, header_style text, name_font text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT b.id, b.name, b.logo, b.accent_color, b.favicon, b.header_style, b.name_font
       FROM brand_web_addresses w JOIN brands b ON b.id = w.brand_id JOIN packages p ON p.id = b.package_id
      WHERE w.host = lower(p_host) AND b.status <> 'closed' AND 'own_web_address' = ANY (p.features) $$;
REVOKE ALL ON FUNCTION brand_look_for_host(text) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT EXECUTE ON FUNCTION brand_look_for_host(text) TO rakancode_crm_web;
  END IF;
END $$;
