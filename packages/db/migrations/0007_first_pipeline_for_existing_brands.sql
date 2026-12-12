-- 12 Dec 2026. Brands created before 0006 get the same first pipeline every new brand now starts with
-- (the "basic" template in packages/core/src/leads.ts). Brands that already have a pipeline are left alone.
DO $$
DECLARE b record; p uuid;
BEGIN
  FOR b IN SELECT id FROM brands WHERE NOT EXISTS (SELECT 1 FROM pipelines WHERE brand_id = brands.id) LOOP
    p := gen_random_uuid();
    INSERT INTO pipelines (id, brand_id, key, name, position) VALUES (p, b.id, 'leads', 'Leads', 1);
    INSERT INTO stages (brand_id, pipeline_id, key, name, position, owner_role, outcome) VALUES
      (b.id, p, 'new', 'New', 1, 'sales', 'open'), (b.id, p, 'contacted', 'Contacted', 2, 'sales', 'open'),
      (b.id, p, 'qualified', 'Qualified', 3, 'sales', 'open'), (b.id, p, 'won', 'Won', 4, NULL, 'won'),
      (b.id, p, 'lost', 'Not going ahead', 5, NULL, 'lost');
    INSERT INTO pipeline_fields (brand_id, pipeline_id, key, label, type, position) VALUES (b.id, p, 'enquiry', 'Enquiry message', 'text', 1);
    INSERT INTO audit_log (brand_id, actor_type, entity, entity_id, action, new_value)
      VALUES (b.id, 'system', 'pipeline', p::text, 'create', '{"template": "basic", "key": "leads", "by": "migration 0007"}');
  END LOOP;
END $$;
