-- 23 Dec 2026. "New leads go to": one person per pipeline who receives its new leads.
-- Empty = the usual routing by role (leads.ts, chooseOwner). Branch leads still go to the branch.
ALTER TABLE pipelines ADD COLUMN lead_owner_id uuid REFERENCES memberships(id) ON DELETE SET NULL;
