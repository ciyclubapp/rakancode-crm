# Working in this repository

Read `README.md` and `docs/architecture.md` first. Product behaviour comes from the Rakancode CRM product design doc; decisions are recorded in `docs/decisions/`.

## Conventions

- TypeScript everywhere. Next.js (App Router) on Cloudflare Workers via OpenNext; PostgreSQL on Neon through Hyperdrive.
- Staging first, always. Never deploy to live without the checklist in `docs/release-process.md`.
- Never put secrets in code, config files, commits or chat. Read them from Worker bindings / environment. A person enters every secret themselves.
- Schema changes are hand-written SQL migrations in `packages/db/migrations/` (never edit one that has reached staging; add a new one). Keep `packages/db/src/schema.ts` in step.
- Every brand-owned table has `brand_id` and FORCED row-level security. Brand data is only touched inside `withBrand` (or `withPlatform` for the Master Admin). The app connects as `rakancode_crm_web`, which must never bypass RLS.
- Every write that changes brand data also writes an `audit_log` row in the same transaction. `audit_log` and `platform_access_log` are append-only.
- Master Admin visits to a brand go through `withPlatform`: a reason is required, the visit is logged in `platform_access_log`, which brands never see, and read-only is the default.
- Packages are data (features and limits). Check limits with `assertWithinLimit`; menus narrow package → brand → country → unit.
- Queries on people or leads are limited to the countries a person may work in; only owners and Super Admins cross countries.
- Phones are stored as digits with country code (60123456789). Times in UTC, shown in the brand's time zone (Asia/Kuala_Lumpur for CIY.Club).
- The AI assistant never quotes prices or grants; a code-level guard blocks money amounts in AI replies. For CIY.Club, leads always meet "Mika, CIY.Club's virtual assistant". Prices and quotations are always sent by a person.
- A Meta Verified number is official Cloud API only and must never be linked by QR.
- Screens are mobile first: left menu (collapsible to icons) on desktop, bottom tab bar on phones, Light / Warm / Dark themes. No top bar.
- Update docs and `CHANGELOG.md` in the same pull request as the code. Commit messages end with `Co-Authored-By: Claude <noreply@anthropic.com>` when Claude helped.
