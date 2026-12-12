# 0002 Brand walls in the database

Date: 12 Dec 2026

Each brand's data is separated by PostgreSQL row-level security, not only by application code. Every brand-owned table has `brand_id` and a FORCED policy; the app connects as `rakancode_crm_web`, which cannot bypass it. Tests run the policies as a non-superuser. A bug in one query therefore cannot show one brand's leads to another.

Note (12 Dec 2026): names on every Neon branch are database `rakancode_crm`, owner role `rakancode_crm_owner` (can bypass row-level security, used only to run migrations) and app role `rakancode_crm_web` (created with NOBYPASSRLS, used by the site). `pnpm db:migrate` refuses to pass if the app role could bypass the walls.
