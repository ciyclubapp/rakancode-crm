-- 13 Dec 2026. Brand logos and icons are served as image files (cached by browsers) instead of being
-- written into every page: a page carrying a large logo several times broke on Cloudflare.
-- A brand's image is public branding (it is on its sign-in page), read by brand id through this function.
CREATE FUNCTION brand_image(p_brand uuid, p_kind text) RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT CASE p_kind WHEN 'logo' THEN b.logo WHEN 'favicon' THEN coalesce(b.favicon, b.logo) END
       FROM brands b WHERE b.id = p_brand AND b.status <> 'closed' $$;
REVOKE ALL ON FUNCTION brand_image(uuid, text) FROM PUBLIC;

-- Before sign-in the look now carries short versions of the images (for cache-busting), not the images.
DROP FUNCTION brand_look_for_host(text);
CREATE FUNCTION brand_look_for_host(p_host text)
  RETURNS TABLE (brand_id uuid, name text, logo_v text, accent_color text, favicon_v text, header_style text, name_font text, sign_in_heading text, name_color text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT b.id, b.name, left(md5(b.logo), 10), b.accent_color, left(md5(b.favicon), 10), b.header_style, b.name_font, b.sign_in_heading, b.name_color
       FROM brand_web_addresses w JOIN brands b ON b.id = w.brand_id JOIN packages p ON p.id = b.package_id
      WHERE w.host = lower(p_host) AND b.status <> 'closed' AND 'own_web_address' = ANY (p.features) $$;
REVOKE ALL ON FUNCTION brand_look_for_host(text) FROM PUBLIC;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakancode_crm_web') THEN
    GRANT EXECUTE ON FUNCTION brand_image(uuid, text) TO rakancode_crm_web;
    GRANT EXECUTE ON FUNCTION brand_look_for_host(text) TO rakancode_crm_web;
  END IF;
END $$;
