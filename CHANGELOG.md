# Changelog

## 2026-12-23 — Lead colours, and leads by person

- Every lead now has one of six colours, worked out by the CRM: late (red), action needed (yellow), new (blue), actively following up (green), win (turquoise), not success (black). Tags show "With Mika", "Mika handed over" and "KIV". Decision 0014.
- Leads → **By person**: all leads under each owner, most urgent first, with filters per colour and for Mika. The normal list shows the colours too and is sorted by urgency. Team & roles shows a bar per person.
- Settings → **Lead colours**: hours before a lead is late, working hours and days, public holidays (migration 0038).

## 2026-12-23 — Mika leaves the team's own numbers alone

- A WhatsApp message from the mobile of someone in the team (for example a reply to a hand-off alert) still shows in the Inbox, but creates no lead and Mika doesn't answer it. A chat set to "Attend this chat" is still answered, so Mika can be tested from a team phone.

## 2026-12-23 — New leads go to a chosen person

- Settings → **New leads go to**: pick one person per pipeline, or keep "Shared by role". Branch leads still go to the branch, and someone marked unavailable is skipped. Existing leads don't move. Audited (migration 0037).
- Fixed: a role given for one pipeline now counts when new leads are shared out. Before, only whole-brand, country and branch roles did, so pipeline-only Sales never received new leads.

## 2026-12-23 — Faster pages: the app runs next to the database (staging)

- The staging Worker now has a placement hint for `aws:ap-southeast-1` (where Neon is), so database round trips are short wherever the visitor is. Scheduled jobs are not placed by this setting. Live needs the same setting when it is set up.

## 2026-12-21 — One person, several pipelines for a role

- Team → a person's roles: where a role applies is now a set of tick boxes (Whole brand, each pipeline, each country, and "Specific branches…"), so one person can be Sales for Leads + Licensing (B2B) + Parents (B2C) at once. Previously only one could be chosen. A warning shows when nothing is ticked. No database change: a role was already stored once per place it applies.

## 2026-12-21 — Reconnect Pages from the picker

- Pages that are already connected can be ticked in the Pages picker ("Connected: tick to refresh") so their Facebook permission and token can be renewed, for example after a permission is added to the login configuration.

## 2026-12-21 — Brands open on their own address

- A person who works in a brand that has its own web address (e.g. crm-staging.ciyclub.app) and opens the CRM on another address (e.g. crm-staging.rakancode.com) is now sent to the brand's own address. They sign in once there (sign-in is per address). The Master Admin's visits from the Platform console stay on the Rakancode address.

## 2026-12-21 — Lead sources in the left menu, menu re-ordered

- "Lead sources" now has its own item in the left menu (and first in the phone "More" list). Order: Mika's Desk, Inbox, Leads, Deals, Lead sources, Hand-offs, Mika Insights, Mika's newsroom, Branch league, Reports, Team & roles, Settings. The phone bar still shows the first four.

## 2026-12-21 — Lead sources can be edited

- Lead sources → **Edit** on each source: change its name and its info/website note; website forms can also change their pipeline. The key and secret link stay the same. Each change is audited. Re-mapping an Instant Form no longer resets a name you edited.

## 2026-12-21 — Choose which Facebook Pages to connect, and disconnect in bulk

- After Facebook, "Connect Facebook Pages" now shows every Page Facebook shared, with a search box, Select all / none and **Connect selected (n)**. Nothing is connected or subscribed until Pages are ticked. Pages already connected, taken by another workspace, or without advertiser access are shown greyed out.
- Connected Pages have tick boxes, Select all / none and **Disconnect selected (n)** (with a confirm). Each Page is stopped on its own and gets its own audit row.
- The Pages Facebook shared wait in a new table `meta_connect_sessions` (migration 0036): sealed with `WHATSAPP_TOKEN_KEY`, only for the person who started it, deleted after 30 minutes or when replaced. The old connect-everything call (`connectMetaPages`) stays for tests and scripts.

## 2026-12-21 — Connect Facebook Pages without a pop-up

- "Connect Facebook Pages" now sends the person to Facebook and back (`/api/meta/connect`) instead of opening a pop-up, which some browsers block. A random state kept in a short-lived cookie stops anyone else completing the sign-in; the result shows on Lead sources.
- Needs each CRM address added under Valid OAuth Redirect URIs in the Meta app (e.g. `https://crm-staging.rakancode.com/api/meta/connect`).

## 2026-12-21 — Meta login configuration for lead ads (staging)

- Meta app got the use case "Capture & manage ad leads with Marketing API" and the login configuration "Connect Pages for lead ads" (General, user access token). `META_LEADS_CONFIG_ID` is set in wrangler.jsonc, so "Connect Facebook Pages" shows on Lead sources.

## 2026-12-21 — Mika's first contact with new form leads

- Settings → Mika → First contact (per pipeline, off by default): a new website-form or Instant Form lead gets a WhatsApp message written by Mika within a minute, from the pipeline's number linked by QR (migration 0035, decision 0013).
- No reply: a reminder after 1 day and after 3 days, then the lead is marked KIV after 5 days. Stops when the lead replies, the team writes, Mika is stopped for the chat, or the lead is closed.
- KIV badge on the lead page, "KIV only" filter and marker in the leads list. Mika now also sees a form's other answers.

## 2026-12-16 — Facebook and Instagram Instant Forms

- Lead sources → "Connect Facebook Pages": a Page admin connects the brand's Pages once; each Instant Form gets a pipeline (migration 0034, decision 0012).
- New submissions arrive within seconds through Meta's webhook (`/api/meta/webhook`), with every answer kept and the ad, campaign and platform it came from.
- Nothing is lost: failed fetches retry every minute, leads from a form without a pipeline wait until it gets one, a Page whose token stops working is flagged "Needs connecting again". "Bring in last 30 days" per form.
- Page tokens are stored sealed (`WHATSAPP_TOKEN_KEY`); new setting `META_LEADS_CONFIG_ID`.

## 2026-12-15 — Sales see every lead in their pipeline

- The standard Sales role now sees every lead in its scope, not only the leads it owns (migration 0033). Scoped to a pipeline: that pipeline's leads. Scoped to a country: that country's leads. Scoped to a branch: that branch's leads. Brand-wide: every lead in the countries they work in. Applies to every brand.
- `leadScope` now understands `leads.view_pipeline` given at country and branch level.
- Branch roles also hold `leads.view_pipeline`, so a branch owner can still give the Sales role at their branch.
- Fix: after saving a team member, the role menus jumped back to the old pipeline until the page was reloaded (React resets a form after its action; the menus kept their first values). The form is now drawn afresh from the saved values after each save.

## 15 Dec 2026: Sales at every level can send messages

- The message box (and "Start WhatsApp chat", "Give to someone", adding and importing leads) checked permissions without the lead's country, pipeline or branch, so only whole-brand roles passed. Now checked against the lead, so sales scoped to a country, pipeline or branch can write to their leads.

## 15 Dec 2026: Branch league and lead protection (phase 5 complete)

- Branch league: reply speed, follow-up, taken in time, won/lost and a score per branch; "Copy the winner" coaching by Mika.
- Lead protection: follow-up of every lead handed to a branch, warnings when a lead looks moved off the platform, and "Who owned this lead" on every lead (migration 0032, decision 0011).
- Fix: branch staff can reply to their branch's leads.

## 15 Dec 2026: A brand's own sending address

- White-label brands can send email from their own address (Master Admin console → Sending address; migration 0031), falling back to Rakancode's if it's refused.

## 14 Dec 2026: Password reset emails keep the brand's address

- The reset link and the email's look now come from the address the reset was asked on, carried in the link itself. The sign-in library sends the email in the background, where the request's address was no longer available, so it fell back to Rakancode's.

## 14 Dec 2026: Give a lead to someone

- "Give to…" in Hand-offs and "Give to someone" on the lead page; moves the lead to the person's pipeline when needed, and alerts them.

## 14 Dec 2026: Hand-offs (phase 5)

- Hand-offs queue: chats Mika hands to a person, and leads passed to a branch with a clock (15 minutes by default) that moves them to the next nearest branch, then back to HQ. Take it / Done, a count on the menu, alerts by email and WhatsApp, settings in Settings → Hand-offs (migration 0030, decision 0010).

## 14 Dec 2026: Mika and auto-responders

- On the third automatic reply from a lead's number, Mika hands the chat to the team without replying (migration 0029).

## 14 Dec 2026: Mika's daily limit per chat is a setting

- Settings → Mika: 8, 20, 50, 100 or no limit per chat per day; a 20-per-hour loop guard always applies (migration 0028).

## 14 Dec 2026: Mika per chat

- Inbox: a Mika switch per chat (follow the number, attend with a wait of 0 to 72 hours, or stop). The default wait after the team writes is now 3 hours (migration 0027).

## 14 Dec 2026: Mika autopilot

- A per-number switch lets Mika answer WhatsApp leads herself, with hand-over to the team, the money and grant guard, and a daily cap per chat (migration 0026).

## 14 Dec 2026: Connect WhatsApp

- Brands connect their own official numbers in Settings → WhatsApp numbers with Meta's Embedded Signup. Tokens and PINs are stored sealed (migration 0025, `WHATSAPP_TOKEN_KEY`). Sends use the brand's own token.

## Unreleased: brands manage their own WhatsApp numbers (decision 0009, 14 Dec)

- **Settings → WhatsApp numbers:** the brand's numbers and their state. People with the new permission **Manage WhatsApp numbers** (owner, Super Admins and Directors by default) add a number to link by QR (risk box, Business package and above), link it (QR or 8-character code) and unlink it, from their own Settings. Every action is in the brand's audit log.
- The database guard accepts number changes from the brand's number admins (after the app's permission check) as well as from the Master Admin; the never-link list still applies. Migration 0024.
- The Platform console stays as the Master Admin's fallback. Official numbers: "Connect WhatsApp" (Meta Embedded Signup) is next.

## Unreleased: WhatsApp numbers linked by QR (decision 0009)

- **Gateway** in Go (whatsmeow), `gateway/`: keeps numbers linked by QR connected 24/7 in a Cloudflare Container (no VPS). WhatsApp login keys in Neon (role `rakancode_gateway`, schema `whatsmeow`, no access to CRM data), so restarts reconnect without a new scan. Reports (messages, receipts, connection changes) go through an outbox to `/api/gateway/events`, signed with `GATEWAY_SECRET`. Sends are human-paced (2–3.5 s apart per number).
- **Platform console:** "Add a number to link by QR" (Business and up, risk box, reason), a linking page with a live QR or 8-character pairing code, and Unlink. Only the number's own phone can finish a link. Never-link list (CIY.Club's Meta Verified number) enforced in the gateway, the app and the database.
- **Inbox:** linked numbers are labelled "Linked by QR", have no 24-hour window or templates, and show "Not connected" when down; replies typed on the phone appear in the thread.
- **Alerts:** logged out / restricted / wrong phone → email to the brand's owners and the Master Admins at once; down 10+ minutes → one email per outage (5-minute cron).
- Migration 0023. CI runs the gateway's vet and tests on PostgreSQL.

## Unreleased: Mika, first release (phase 4)

- **Draft with Mika** in each WhatsApp chat: Mika writes a reply from the chat, the lead's details and the brand's instructions; a person checks, edits and sends it. Drafts that mention money or grants are held back. Sent drafts are marked (as is / edited).
- **Mika on each lead** (chat panel and lead page): summary, next step and a hot / warm / cold score, updated on request.
- **Today's brief** on Mika's Desk, and emailed at 8:30 in the brand's time zone (switch in My profile).
- **Mika Insights** (Business and up): ask about your leads; answers with a chart, counting only leads you may see.
- **Settings → Mika**: instructions for the whole brand and per pipeline (new permission "Edit Mika's instructions").
- Migration 0022: brand time zone, `mika_instructions`, `lead_ai`, `ai_usage`, `brief_runs`, `messages.mika_draft`, `memberships.morning_brief`, `brief_due()`.
- The Worker now has an hourly cron (`worker.ts`). Needs the secret `ANTHROPIC_API_KEY`, entered by a person. See decision 0008.

## Unreleased: Suspend and delete branches

- Suspend, resume and delete a branch (migration 0021): only HQ (the brand owner or a Super Admin, in Settings → Branches), the branch's own Branch owner, and the Master Admin (Platform console, with a reason in the private log). Managers and Admins can't, even with "Add and change branches".
- Suspended by HQ or the Master Admin: nobody keeps branch-level access to its leads, the Branch owner included, and only HQ or the Master Admin resumes it. Suspended by its Branch owner: their staff lose access; the owner keeps it and can resume. Brand-wide people are unaffected. Editing a suspended branch doesn't lift the suspension.
- Delete only an empty branch (no leads, people, open invitations or lead sources; the deleting Branch owner's own role doesn't count and ends with it); otherwise a clear message says to suspend or close it. HQ can't be suspended or deleted. All audited.

## Unreleased: Branches and Branch owners

- Settings → Branches: every centre (HQ, HQ-run centre, sublicensee centre, franchise) with its owners, managers, people and open leads; add or change a centre (name, type, status, town, state, postcode, address, contact number), within the package's branch limit; HQ stays HQ and can't be closed; audited (migration 0020).
- New standard role Branch owner (for a sublicensee): their branches' leads and reports, sending messages, and inviting their own staff into their own branches only, with roles below their own (no team managers, nothing they can't do there themselves). The team screens show them only their branches' people; they manage only people whose roles are all in their branches.
- One person, several branches: in Team, pick a role, then tick one or more branches (any role can be limited to branches). Ticking Branch owner ticks "Can see prices" (HQ can untick).

## Unreleased: Settings as a list of sections

- Settings shows Brand and Pipelines as closed sections with a one-line summary; picking one opens it in full and closes the other. After saving (or adding a pipeline) that section stays open; ?open=brand or ?open=pipelines opens one directly. More sections slot in the same way.

## Unreleased: Full white label on partner addresses

- On a partner's own address nothing says Rakancode: no "New here? Start free" on sign-in; the sign-up page says accounts are by invitation and refuses to create a workspace; the join page no longer mentions a Rakancode password; a partner without its own image gets a blank tab icon, never Rakancode's.
- Emails in the partner's own name, logo and colour: password reset (asked on the partner's address; its link now uses that address too, it used to point at Rakancode's) and invitations from brands with own branding (link on the brand's own web address). Sender name is the brand. Starter brands still send as Rakancode.
- The WhatsApp invitation text no longer mentions Rakancode for anyone. Colour preset "Rakancode teal" renamed "Teal".

## Unreleased: Automatic logo compression

- Logos are made light in the browser before upload: fitted in 256 px (then 224, 192 if needed) and saved as PNG or WebP at falling quality (transparency kept) until 40 KB or less; never more than 200 KB. Files up to 15 MB are accepted. A small logo already within 256 px is kept exactly as uploaded. The saved size is shown, e.g. "Saved at 256×256 px, 16 KB (from 7.1 MB)".

## Unreleased: Brand images served as files

- Fixed: with a large logo (CIY.Club's is 131 KB) the Settings page broke on Cloudflare: the logo was written into the page about eight times and part of the page showed as text. Logos and browser icons are now served from /api/brand/{brand}/{logo|favicon} as cached image files (migration 0019); pages carry only their address. The settings form sends an image back only when it was changed or removed.

## Unreleased: Sign-in heading back, brand name colour

- Sign-in heading per brand is back in Settings → Brand (empty means "Sign in to CRM System").
- Brand name colour (migration 0018): normal text, the brand colour, a preset or any colour; shown in the menu and on the sign-in pages at the brand's address, lightened in the dark theme so it stays readable.

## Unreleased: Brand header, font and browser icon

- Settings → Brand (migration 0016): choose what shows at the top (logo and name, logo only at its own shape, or name only), a font for the brand name (12 Google Fonts, loaded only for the letters of the name), and a browser icon (cut to a 64 px square PNG; the logo is used when there's none). Applies to the menu, the sign-in pages at the brand's address and the browser tab.
- Sign-in heading: each brand writes its own in Settings → Brand (migration 0017; 2 to 80 characters), shown on its web address; empty means the default, "Sign in to CRM System".

## Unreleased: Branded sign-in by web address

- A brand's own web addresses (migration 0015, added by the Master Admin in Platform → brand → Web addresses, with a reason, audited). Sign-in, forgot password, reset, join and sign-up pages at that address show the brand's logo, name and colour; signing in there opens that brand. Only for packages with their own web address (Network and Global); the public lookup returns name, logo and colour only.
- Sign-in page: mobile first; "Forgot password?" and "New here? Start free" on one line at the right.

## Unreleased: Brand settings (white label)

- Settings → Brand: brand name, logo (PNG/JPEG/WebP, shrunk to 256 px in the browser; SVG refused because it can carry script), brand colour (8 presets or any colour), website, contact email and number, with a live preview. Needs "Brand settings" permission (owners always); every change is audited (migration 0014).
- The menu now shows the brand's own logo and name once (the separate "Rakancode" name is gone); "Powered by Rakancode" sits quietly at the bottom on Starter only (Business, Network and Global include own branding, so no credit). The brand colour paints buttons, chat bubbles, links, the selected menu item and Mika's Desk in every theme, with readable text on it worked out automatically. The browser tab shows the brand name.

## Unreleased: New inbox look and text size

- Inbox uses the whole screen: conversation list, chat, and a lead panel (stage you can change in place, owner, phone, details, recent timeline, link to the full lead). The panel can be hidden (remembered per device); on smaller laptops it opens as a sheet; phones show the list or the chat with a back button.
- Chat looks like a chat: bubbles with tails, time, sender and ticks inside, day dividers (Today, Yesterday, weekday), a soft dotted background in each theme, coloured initials for every contact, bold unread rows with counts, coloured stage chips, and a composer that grows as you type with a round send button.
- Text size: Small, Regular or Large in My profile (with the theme), per person and device; the inbox and the app's buttons, menus and forms follow it.

## Unreleased: WhatsApp usernames and Graph API v27.0

- WhatsApp usernames (migration 0013): people who hide their number behind a username are identified by Meta's business-scoped user ID. They still become leads (country from the ID) and conversations; the inbox, lead list and lead page show @username; search finds it; replies go to the user ID as Meta's `recipient` when no phone is known (the phone stays preferred when we have it).
- One thread per person: a message is matched by user ID first, then phone, and a conversation known by phone picks up the user ID when Meta first sends it. When Meta reports a user ID change (system message), the conversation and lead follow the new ID.
- Graph API moved to v27.0 (Meta's latest; nothing in its changelog touches the WhatsApp calls we use). `WHATSAPP_GRAPH_VERSION` var updated on staging.

## Unreleased: Phase 3 WhatsApp inbox

- WhatsApp through Meta's official Cloud API (Graph API v26.0, one setting). Migration 0012: numbers (`channel_accounts`), conversations and messages, all behind the brand wall; message history can't be deleted from the app; only Master Admin mode can connect or change numbers.
- Webhook `/api/whatsapp/webhook`: Meta's verification handshake, every POST checked against the app secret's signature, repeats harmless (Meta's message id is unique), unknown numbers ignored, delivery ticks only move forward.
- A new contact becomes a lead through the number's own source and pipeline, with the same merge rules as forms; a closed lead's contact writing again starts a new enquiry.
- Inbox: conversations of the leads each person may see (Mine, Unread, search), thread with ticks and senders, free text inside the 24-hour window and approved templates (fetched from Meta, with field preview) any time. Messages are recorded before Meta is called, so a failure stays visible with Meta's reason in plain words. Refreshes every 5 seconds. List beside the thread on wide screens, thread alone on phones.
- Lead page: "WhatsApp chat" opens or starts the conversation on the brand's number.
- Master Admin console: connect a number to a brand (phone number ID, WABA ID, pipeline; package limit on chat numbers), pause or disconnect it, all with a reason in the private log.
- Managers can now send messages.

## Unreleased: Email and password reset

- Email through Cloudflare Email Service (`EMAIL` binding, sending domain mail.rakancode.com, sender restricted to no-reply@mail.rakancode.com); SendGrid kept as a switchable backup (`MAIL_PROVIDER=sendgrid`). Locally, emails go to the server log.
- Forgot password on the sign-in page: same answer whether or not the email has an account; the link works once for 1 hour; other devices are signed out after a reset; at most 3 emails an hour per address and 10 per network address (migration 0011, hashes only).
- Invitations are also emailed; if the email fails, the link and WhatsApp button still work and the inviter is told.

## Master Admin console

- /platform, for the Master Admin only (everyone else gets "not found"; a Platform link appears only for them): all brands with owner, package, status, people and leads; a brand page to change package or status (reason required, logged privately, and shown in the brand's own history as "platform"); read-only support visits with a reason; the private visit log; the packages and their limits.
- Status is enforced: Closed hides the brand from its people and stops its form links; Read-only lets people look but refuses every change with a clear message, while new leads keep arriving.
- Moving a brand to a smaller package reports the limits it is now over; it keeps working but can't add more.

## Team and roles

- Seven standard roles; renaming (Business+), custom roles from a permission checklist (Network+), branch and country limits by package (migration 0010).
- Team page: people with roles, limits, mobile, open leads and availability; invite by full name, email, mobile with country code and roles, plus optional prices, end date and staff ID. The invitation link is shown once with a "Send by WhatsApp" button; new link or cancel for open invitations.
- Join page: set a password (or use an existing account), confirm mobile, add a photo and language, and join. Email must match the invitation.
- Person page (edit roles, prices, end date, availability; remove with leads handed on), My profile, Roles page. Removed people see a clear "not part of a team" page.
- Owner's mobile asked at sign-up. Lead routing skips people not available for leads; access ends on a person's end date.
- Fixed: database connections were never closed after a request (found when the local database ran out of connections); they now close after 5 idle seconds.

## Phase 2 lead intake

- Screens: Leads (pipeline tabs, stage filters with counts, search, Mine, add by hand, CSV import up to 500 rows), lead page (call, WhatsApp, email, stage picker that enforces required fields, field editing with prices hidden from those without prices.see, notes, timeline showing repeat enquiries), Lead sources (add a website form and get its secret link once; replace a link), Settings (add pipelines from templates within the package limit). Mika's Desk shows new today, waiting for first contact and yours.
- Who sees which leads is decided in one tested place (owner: all; view_all: their countries; view_pipeline; view_unit; otherwise their own).
- Fixed before release: JSON written through postgres.js was stored as a JSON string (PGlite hid it). All JSON is now sent as text and converted by the database; the business-rule tests also run on real PostgreSQL in CI.
- Migration 0009: only the Master Admin can change a brand's package or status.
- Leads data model (migration 0006): pipelines, stages, fields, lead sources with secret links, leads, append-only lead timeline; all behind the brand wall.
- Every brand gets a first pipeline; migration 0007 gave one to brands created earlier. CIY.Club's licensing, parents and coach pipelines are templates.
- Website form address: `POST /api/intake/<secret token>` takes JSON (Wix), form posts (Hostinger, HTML) and multipart; answers only accepted or not. Labels in English or Malay are recognised for name, phone, email and country; each pipeline field lists the wordings it catches (migration 0008); anything unrecognised is kept as an extra.
- Intake rules: phone numbers stored as digits with country code, repeat enquiries merge into the open lead and only fill gaps, routing to the least busy person with the right role.

## Phase 1 foundation

- Brands, brand groups, countries, units, memberships and scoped roles with row-level security on every brand table.
- Packages as data: Starter (free forever), Business, Network, Global, with feature flags and user/branch/country limits.
- Master Admin support access with a required reason and a private, append-only visit log.
- Sign-in and sign-up with Better Auth; sign-up creates a Starter brand with its head country and HQ.
- App shell: left menu collapsible to icons, brand switcher, Light/Warm/Dark themes, bottom tab bar on phones; Mika's Desk first page.
- The app role can read packages but not change them, cannot see the migration record, and cannot edit or delete either log (migration 0005). Tests now use the real grants from the migrations.
- Sign out from the left menu; phones get a More page with the remaining menus, theme switch and sign-out.
- Staging addresses crm-staging.rakancode.com and crm-staging.ciyclub.app (workers.dev kept as backup); sign-in trusts every address listed in `TRUSTED_ORIGINS`.
- Automatic staging deploys from GitHub Actions after CI passes on `main` (needs the `CLOUDFLARE_API_TOKEN` secret in the `staging` environment).
- Staging database built: migrations 0001 to 0005 applied on the Neon `staging` branch (12 Dec 2026).
- Neon names: database `rakancode_crm`, owner role `rakancode_crm_owner` (migrations only), app role `rakancode_crm_web` (no bypass of row-level security).
- Local dev database (`pnpm dev:db`), Neon migration script (`pnpm db:migrate`), CI.
