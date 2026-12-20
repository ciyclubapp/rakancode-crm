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

## Email

- **Main sender: Cloudflare Email Service** (included in Workers Paid; this account is on it). Sending domain `mail.rakancode.com` (Email Service → Email Sending, DNS configured). The Worker's `EMAIL` binding may only send as `no-reply@mail.rakancode.com` ("Rakancode"). New accounts start at 200 emails a day; request a higher quota before launch.
- **Backup: SendGrid.** Set `MAIL_PROVIDER=sendgrid` and the Worker secret `SENDGRID_API_KEY` (Mail Send only) to switch. Use a Rakancode-owned SendGrid account, not CIY.Club's.
- Locally, with neither, emails are printed to the server log.

## WhatsApp (phase 3)

1. Worker secrets on `rakancode-crm-staging`, each entered by Linggam: `WHATSAPP_TOKEN` (system user token with whatsapp_business_messaging and whatsapp_business_management), `WHATSAPP_APP_SECRET` (Meta app → App settings → Basic), `WHATSAPP_VERIFY_TOKEN` (any long random text, also typed into Meta).
2. Meta app → WhatsApp → Configuration: callback URL `https://crm-staging.rakancode.com/api/whatsapp/webhook`, the same verify token, subscribe to `messages`.
3. Subscribe the WABA to the app (WhatsApp Manager or `POST /{waba-id}/subscribed_apps`).
4. Platform → the brand → WhatsApp numbers: name, number, phone number ID, WABA ID, pipeline, reason.
5. The test number only messages approved recipients (Meta → API Setup → "To").

## Mika (phase 4)

1. Worker secret on `rakancode-crm-staging`, entered by Linggam: `ANTHROPIC_API_KEY` (Anthropic Console → API keys; a key for a Rakancode workspace with a monthly spend limit). Cloudflare dashboard → Workers → rakancode-crm-staging → Settings → Variables and Secrets → Add → type Secret. Optional plain variables: `AI_MODEL` (default `claude-sonnet-5-5`), `AI_BASE_URL` (a Cloudflare AI Gateway address).
2. The hourly cron (`30 * * * *`) comes from `wrangler.jsonc` with each deploy. Briefs go to people for whom it is 8:xx in their brand's time zone.
3. Check: open a chat → "Draft with Mika"; open a lead → "Ask Mika to read this lead"; Business brands → Mika Insights.

## WhatsApp numbers linked by QR (decision 0009)

The gateway (Go, `gateway/`) runs in a Cloudflare Container started by the Worker; the account is on the Workers Paid plan, which containers need. Deploys build its image from `gateway/Dockerfile`.

1. **Database role.** Migration 0023 creates the role `rakancode_gateway` (no sign-in yet, no access to CRM tables) and its schema `whatsmeow`. In the Neon SQL Editor (branch `staging`, database `rakancode_crm`), switch on sign-in with a password you generate and save it in your password manager:
   `ALTER ROLE rakancode_gateway LOGIN PASSWORD '<new password>';`
   Then build its connection string: the staging connection string with user `rakancode_gateway`, that password, and `?sslmode=require` (the direct host, not the pooler).
2. **Worker secrets** on `rakancode-crm-staging`, each entered by Linggam: `GATEWAY_DATABASE_URL` (that connection string) and `GATEWAY_SECRET` (any random text of 32+ characters, e.g. from `openssl rand -hex 32`). The Worker passes both to the container only.
3. **Never-link list.** `NEVER_LINK` in `wrangler.jsonc` (the gateway refuses these) and the `never_link_numbers` table (the CRM refuses them). Both hold CIY.Club's Meta Verified number +60 11-5665 2055.
4. **Linking.** Platform console → the brand → WhatsApp numbers → "Add a number to link by QR" (Business package and above; tick the risk box) → "Show the code" → scan on that number's phone (WhatsApp → Linked devices → Link a device), or use the 8-character code. Only that number's phone can finish; any other phone is unlinked straight away.
5. **Alerts.** Logged out, restricted or wrong phone: the brand's owners and the Master Admins are emailed at once. Down for 10+ minutes: one email per outage (5-minute cron, which also wakes the gateway if Cloudflare restarted it).

## Connect WhatsApp (Embedded Signup)

1. Meta app Rakancode CRM → Facebook Login for Business → Configurations: login variation **WhatsApp Embedded Signup**, product **WhatsApp Cloud API** only, token **Never** expires, assets **WhatsApp accounts**, permissions whatsapp_business_management and whatsapp_business_messaging. Put the configuration ID in `WHATSAPP_ES_CONFIG_ID` (wrangler.jsonc, not a secret).
2. Facebook Login for Business → Settings: Client OAuth login, Web OAuth login, Enforce HTTPS, Embedded browser OAuth login, Strict mode and Login with the JavaScript SDK all on. Add every domain the CRM is served from to Allowed domains and Valid OAuth redirect URIs.
3. Secret `WHATSAPP_TOKEN_KEY`: 64 random characters, entered by a person. Changing it later makes the stored tokens unreadable, so brands would have to connect again.
4. `WHATSAPP_APP_SECRET` must be the Rakancode CRM app's secret (it signs webhooks and does the code exchange).

## Meta Instant Forms (decision 0012)

1. Meta app Rakancode CRM → Facebook Login for Business → Configurations → Create: name "Connect Pages for lead ads", login variation **General**, token **User access token**, expiry **Never** if offered, permissions pages_show_list, pages_read_engagement, pages_manage_metadata, pages_manage_ads, leads_retrieval, ads_read. The app first needs the use case "Capture & manage ad leads with Marketing API" (Use cases → Add), or these permissions are not offered; pages_manage_metadata is not offered in the configuration and is not needed to connect. Under Facebook Login for Business → Settings → Valid OAuth Redirect URIs add `https://crm-staging.rakancode.com/api/meta/connect` and `https://crm-staging.ciyclub.app/api/meta/connect` (the button uses a full-page redirect, not a pop-up). Put the configuration ID in `META_LEADS_CONFIG_ID` (wrangler.jsonc, not a secret; staging value is 1120401331024303).
2. Meta app → Webhooks → choose **Page** → Subscribe to this object: callback URL `https://crm-staging.rakancode.com/api/meta/webhook`, the same verify token as WhatsApp (`WHATSAPP_VERIFY_TOKEN`), then subscribe to the `leadgen` field.
3. Meta Business Suite → Settings → Leads access (for each Page): allow the Rakancode CRM app, or leave access open.
4. CRM → Lead sources → Connect Facebook Pages (a Page admin), Facebook then returns to the CRM, which lists every Page Facebook shared: tick the ones to connect and press Connect selected (use Disconnect selected to remove extra ones later); choose a pipeline for each form.
5. Test: developers.facebook.com/tools/lead-ads-testing → the Page and form → Create lead → it appears in the CRM within seconds. Delete the test lead there afterwards.

## A brand's own sending address

So a white-label brand's emails don't come from mail.rakancode.com (example: CIY.Club → no-reply@mail.ciyclub.app):
1. Cloudflare → Email Service → Email Sending → Onboard Domain: the brand's sending subdomain (e.g. `mail.ciyclub.app`). Its zone must be in this account; Cloudflare adds the DNS records.
2. wrangler.jsonc: add the address to the `EMAIL` binding's `allowed_sender_addresses` and to the `MAIL_FROM_ALLOWED` var.
3. Master Admin console → the brand → Sending address: enter it (with a reason).
If Cloudflare refuses the brand's address, the email goes from Rakancode's address instead, so nothing is lost.
