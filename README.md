# Rakancode CRM

A white-label, subscription CRM for brands that run many branches, partners or franchisees across countries, with Mika, an AI assistant that works on the user's behalf once they consent. CIY.Club is the first brand.

- **Live:** crm.rakancode.com (Rakancode) and crm.ciyclub.app (CIY.Club), once released
- **Stack:** Next.js 16 on Cloudflare Workers (OpenNext) · PostgreSQL on Neon via Hyperdrive · Better Auth · Drizzle · pnpm + Turborepo
- **Packages:** Starter (free forever), Business, Network, Global

## Layout

| Folder | What it holds |
| --- | --- |
| `apps/web` | The Next.js app: sign-in, sign-up, app shell, pages |
| `packages/db` | SQL migrations (with row-level security), Drizzle schema, migration runner, test database |
| `packages/core` | Business rules: brand walls, access and roles, packages and limits, menus, staff IDs, audit, Master Admin access |
| `scripts` | Local dev database and the Neon migration script |
| `docs` | Architecture, decisions, setup and release process |

## Run it on your machine

```bash
pnpm install
pnpm dev:db          # in-memory PostgreSQL on localhost:5433 with every migration applied
# in another terminal; BETTER_AUTH_SECRET is any long random string for local use only
DATABASE_URL=postgres://postgres@127.0.0.1:5433/postgres BETTER_AUTH_SECRET=... APP_URL=http://localhost:3000 pnpm dev
```

Open http://localhost:3000/sign-up and create a brand. Local data disappears when `dev:db` stops.

## Checks

```bash
pnpm typecheck && pnpm test && pnpm --filter @rakancode/web build
```

Tests run against PGlite (real PostgreSQL in memory) as a non-superuser, so row-level security is exercised.

## Deploying

See `docs/setup/staging.md` (one-time setup) and `docs/release-process.md`.
