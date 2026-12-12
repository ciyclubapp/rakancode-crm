# 0002 Brand walls in the database

Date: 12 Dec 2026

Each brand's data is separated by PostgreSQL row-level security, not only by application code. Every brand-owned table has `brand_id` and a FORCED policy; the app connects as `rakancode_app`, which cannot bypass it. Tests run the policies as a non-superuser. A bug in one query therefore cannot show one brand's leads to another.
