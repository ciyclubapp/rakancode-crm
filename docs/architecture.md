# Architecture

Full version with diagrams: the "Rakancode CRM: architecture and technology" Claude Doc. This file is the short version engineers keep next to the code.

## Request path

Browser → Cloudflare Worker (Next.js via OpenNext) → Hyperdrive (connection pool, Singapore) → Neon PostgreSQL (aws-ap-southeast-1).
Each request makes one small postgres.js client (`apps/web/src/lib/db.ts`) shared by sign-in and app code.
The Worker has a placement hint for the database's region (`wrangler.jsonc` → `placement`), because a page makes several queries one after another. Cron handlers are not placed.

## Neon

Project `rakancode-crm`: branch `live` (default) and branch `staging`. Database `rakancode_crm`. Two roles per branch: the owner `rakancode_crm_owner` (can bypass row-level security, used only for migrations) and `rakancode_crm_web` (used by the app, subject to row-level security).

## Tenancy

- A **brand** is a customer workspace. Brands can be grouped (one owner, brand switcher, combined dashboard).
- Inside a brand: **countries** → **units** (HQ, HQ-managed, branch, partner, franchisee) → people via **memberships** and **role assignments** scoped to brand, country, unit or pipeline, with optional end dates.
- Every brand-owned row has `brand_id`. Row-level security is FORCED and reads `app.brand_id`, `app.user_id` and `app.platform` set by `withBrand` / `withPlatform` inside each transaction.
- Master Admin support mode (`withPlatform`) needs a reason, logs to `platform_access_log` first, and is read-only unless write mode is chosen. Brands cannot see that log; nobody can change or delete it.

## Sign-in

Better Auth, tables in schema `auth`, uuid ids. A trigger mirrors each sign-in account into `public.users` so the rest of the system uses one person id. Brands choose Rakancode sign-in or their own hub (CIY.Club uses its Keycloak hub; its CIY.Club ID is passed in and never created or changed by Rakancode). Hub sign-in arrives in a later phase.

## Packages and menus

`packages` rows hold features and limits. `assertWithinLimit` stops users, branches or countries beyond the package. Menus are on when the package allows them, then can be narrowed per brand, country and unit (`menu_settings`).

## Build phases

1. Foundation (this code): tenancy, sign-in, roles, packages, app shell
2. Lead intake (forms, ads, secret links): website forms and imports; Meta Instant Forms added 16 Dec 2026 (decision 0012)
3. Messaging (WhatsApp official + QR in Cloudflare Containers, Messenger/Instagram, LINE, Telegram, SMS, TikTok, email, Slack)
4. Mika and Mika Insights
5. Network features (hand-off timer, decision 0010; branch league and lead protection, decision 0011): done. Then CIY.Club goes live
6. Subscriptions (Stripe, PayPal)
