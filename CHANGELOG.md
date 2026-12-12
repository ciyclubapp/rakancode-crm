# Changelog

## Unreleased: Phase 1 foundation

- Brands, brand groups, countries, units, memberships and scoped roles with row-level security on every brand table.
- Packages as data: Starter (free forever), Business, Network, Global, with feature flags and user/branch/country limits.
- Master Admin support access with a required reason and a private, append-only visit log.
- Sign-in and sign-up with Better Auth; sign-up creates a Starter brand with its head country and HQ.
- App shell: left menu collapsible to icons, brand switcher, Light/Warm/Dark themes, bottom tab bar on phones; Mika's Desk first page.
- Neon names: database `rakancode_crm`, owner role `rakancode_crm_owner` (migrations only), app role `rakancode_crm_web` (no bypass of row-level security).
- Local dev database (`pnpm dev:db`), Neon migration script (`pnpm db:migrate`), CI.
