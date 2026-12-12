-- A signed-in person can list their own memberships and the brands they belong to (for the brand
-- switcher), without seeing anything else of those brands until a brand is chosen. 12 Dec 2026.
CREATE POLICY my_memberships ON memberships FOR SELECT USING (user_id = app_user());
CREATE POLICY my_brands ON brands FOR SELECT USING (
  EXISTS (SELECT 1 FROM memberships m WHERE m.brand_id = brands.id AND m.user_id = app_user() AND m.active));
