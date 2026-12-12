# One-time setup for staging

Secrets are entered by a person, never pasted into code, commits or chat.

1. **App role on the Neon staging branch.** In the Neon console (branch `staging`, database `rakancode`), as the owner, run with your own generated password:
   `CREATE ROLE rakancode_app LOGIN PASSWORD '<new password>' NOBYPASSRLS;`
   Keep the password in your password manager.
2. **Migrations.** From a laptop: `MIGRATION_DATABASE_URL='<staging owner connection string>' pnpm db:migrate`. It stops if `rakancode_app` can bypass row-level security.
3. **Hyperdrive.** Cloudflare dashboard → Hyperdrive → Create, name `rakancode-staging`, using the staging connection string for `rakancode_app`. Put the new id in `apps/web/wrangler.jsonc` (env `staging`, replacing `REPLACE_WITH_STAGING_HYPERDRIVE_ID`).
4. **Sign-in secret.** `cd apps/web && npx wrangler secret put BETTER_AUTH_SECRET --env staging` and paste a long random value (for example from `openssl rand -hex 32`).
5. **Deploy.** `pnpm --filter @rakancode/web deploy:staging`, then sign up on the staging address and check Mika's Desk.
