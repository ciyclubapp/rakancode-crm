# One-time setup for staging

Secrets are entered by a person, never pasted into code, commits or chat.

Names on every Neon branch: database `rakancode_crm`; owner role `rakancode_crm_owner` (database updates only, can bypass row-level security); app role `rakancode_crm_web` (what the site uses, cannot bypass). Both roles and the database already exist on `live` and `staging`.

1. **Passwords.** (Done for staging on 12 Dec 2026.) In the Neon console, branch `staging` → Roles → `rakancode_crm_owner` → Reset password, and save the new one in your password manager. Then open the SQL Editor (branch `staging`, database `rakancode_crm`) and switch on sign-in for the app role with a password you generate:
   `ALTER ROLE rakancode_crm_web LOGIN PASSWORD '<new password>';`
   Save it in your password manager too.
2. **Migrations.** (Done for staging on 12 Dec 2026: 0001 to 0005.) From a laptop: `MIGRATION_DATABASE_URL='<staging owner connection string>' pnpm db:migrate`. It stops if `rakancode_crm_web` can bypass row-level security.
3. **Hyperdrive.** Never point it at `rakancode_crm_owner`: that role bypasses row-level security. Cloudflare dashboard → Hyperdrive → Create, name `rakancode-crm-staging` (live: `rakancode-crm-live`), using the staging connection string for `rakancode_crm_web` (not the owner). (Done for staging on 12 Dec 2026, caching off: id `9b39b4373cf549f4b74658b84df57cae` is in `apps/web/wrangler.jsonc`.)
4. **Sign-in secret.** `cd apps/web && npx wrangler secret put BETTER_AUTH_SECRET --env staging` and paste a long random value (for example from `openssl rand -hex 32`).
5. **Automatic deploys.** Every merge to `main` deploys staging from GitHub Actions once CI passes. One-time: create a Cloudflare API token (My Profile → API Tokens → template "Edit Cloudflare Workers", account Ciyclubapp@gmail.com's Account) and add it in GitHub → repo Settings → Environments → `staging` → secret `CLOUDFLARE_API_TOKEN`. Paste it there only. The token may attach addresses (Workers Routes: Edit, Zone: Read) on `rakancode.com` and `ciyclub.app` only.
6. **Deploy by hand (if needed).** `pnpm --filter @rakancode/web deploy:staging`, then sign up on https://rakancode-crm-staging.ciyclubapp.workers.dev and check Mika's Desk.

## Staging addresses

- https://crm-staging.rakancode.com (main address, `APP_URL`)
- https://crm-staging.ciyclub.app (CIY.Club side)
- https://rakancode-crm-staging.ciyclubapp.workers.dev (backup)

Live will be crm.rakancode.com and crm.ciyclub.app. All four names were checked unused on 12 Dec 2026; Cloudflare refuses rather than overwrite an existing DNS record, so adding them cannot disturb anything already running.

## Master Admin

Master Admin is never granted from inside the app. It is set once per branch by the owner role:
`UPDATE users SET platform_role = 'master' WHERE email = '<email>' AND platform_role IS NULL;`

| Branch | Master Admin | Granted |
| --- | --- | --- |
| staging | admin@rakancode.com | 12 Dec 2026, at Linggam's request |

The CIY.Club brand owner account (ciyclubapp@gmail.com) is deliberately a separate, ordinary account.

## Email (SendGrid)

- Sender: no-reply@rakancode.com ("Rakancode"), set in `wrangler.jsonc` vars.
- SendGrid: rakancode.com authenticated (Settings → Sender Authentication → Domain Authentication; its DNS records are in Cloudflare).
- Worker secret `SENDGRID_API_KEY` on rakancode-crm-staging: an API key with **Mail Send** permission only, entered by a person in Cloudflare → Workers → rakancode-crm-staging → Settings → Variables and secrets.
- Without the key, staging can't send email (resets quietly don't send; invitations say the email failed and offer the link and WhatsApp). Locally, emails are printed to the server log instead.
