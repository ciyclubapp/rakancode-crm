# 0002 Brand walls in the database

Date: 12 Dec 2026

Each brand's data is separated by PostgreSQL row-level security, not only by application code. Every brand-owned table has `brand_id` and a FORCED policy; the app connects as `rakancode_web`, which cannot bypass it. Tests run the policies as a non-superuser. A bug in one query therefore cannot show one brand's leads to another.

Note (12 Dec 2026): Neon's console-created role `rakancode_app` owns the database and can bypass row-level security, so it is used only to run migrations. The app connects as `rakancode_web`, created with NOBYPASSRLS; `pnpm db:migrate` refuses to pass if that role could bypass the walls.
