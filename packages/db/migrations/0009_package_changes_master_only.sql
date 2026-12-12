-- 12 Dec 2026. A brand's package and status change only in Master Admin mode (later: also when a
-- subscription payment says so, through the same mode). Brands can still edit their own name and settings.
CREATE FUNCTION guard_brand_plan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.package_id IS DISTINCT FROM OLD.package_id OR NEW.status IS DISTINCT FROM OLD.status) AND NOT app_is_master() THEN
    RAISE EXCEPTION 'Only the platform owner can change a brand''s package or status';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER brands_plan_guard BEFORE UPDATE ON brands FOR EACH ROW EXECUTE FUNCTION guard_brand_plan();
