-- 15 Dec 2026. Sales see every lead in their pipeline, not only their own (Linggam). The standard Sales role
-- gets leads.view_pipeline; scoped to a pipeline it covers that pipeline, to a country that country, to a
-- branch that branch, and brand-wide every lead in their countries.
SELECT set_config('app.platform', 'master', true);
UPDATE roles SET permissions = array_append(permissions, 'leads.view_pipeline'),
                 description = 'See and work every lead in their pipeline, and message them.'
 WHERE id = 'sales' AND brand_id IS NULL AND NOT ('leads.view_pipeline' = ANY(permissions));

-- Branch roles hold it too (at a branch it means that branch's leads, as leads.view_unit does), so a branch
-- owner can still give the Sales role at their branch: nobody gives a role with more than they have.
UPDATE roles SET permissions = array_append(permissions, 'leads.view_pipeline')
 WHERE id IN ('branch_owner', 'branch_manager', 'branch_admin') AND brand_id IS NULL AND NOT ('leads.view_pipeline' = ANY(permissions));
