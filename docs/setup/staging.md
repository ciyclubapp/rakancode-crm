# One-time setup for staging

Secrets are entered by a person, never pasted into code, commits or chat.

1. **App role on the Neon staging branch.** In the Neon console (branch `staging`, database `rakancode`), as the owner (`rakancode_app`), run with your own generated password:
   `CREATE ROLE rakancode_web LOGIN NOBYPASSRLS PASSWORD '<new password>';`
   Keep the password in your password manager.
2. **Migrations.** From a laptop: `MIGRATION_DATABASE_URL='<staging owner connection string>' pnpm db:migrate`. It stops if `rakancode_web` can bypass row-level security.
3. **Hyperdrive.** Never point it at `rakancode_app`: that role bypasses row-level security. Cloudflare dashboard → Hyperdrive → Create, name `rakancode-staging`, using the staging connection string for `rakancode_web` (not the owner). Put the new id in `apps/web/wrangler.jsonc` (env `staging`, replacing `REPLACE_WITH_STAGING_HYPERDRIVE_ID`).
4. **Sign-in secret.** `cd apps/web && npx wrangler secret put BETTER_AUTH_SECRET --env staging` and paste a long random value (for example from `openssl rand -hex 32`).
5. **Deploy.** `pnpm --filter @rakancode/web deploy:staging`, then sign up on the staging address and check Mika's Desk.
