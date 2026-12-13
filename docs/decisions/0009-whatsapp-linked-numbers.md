# 0009 WhatsApp numbers linked by QR (13 Dec 2026)

## Decided (Linggam)
- A brand may run a WhatsApp number **linked by QR** (as a linked device, like WhatsApp Web) instead of Meta's official Cloud API, accepting the risk that WhatsApp restricts or bans the number. For CIY.Club: +60 10-810 6870 (licensing) and +60 10-302 9630 (parents).
- A number on the official Cloud API, and any Meta Verified number, is **never** linked by QR. For CIY.Club: +60 11-5665 2055.
- The gateway is written in **Go with whatsmeow**: the option with fewer problems (steadier reconnects than Baileys). It is the only Go in this repo (`gateway/`); everything else stays TypeScript.
- **No VPS.** The gateway runs in a **Cloudflare Container** started by the Rakancode CRM Worker. WhatsApp login keys are kept in Neon (own schema and role), so a restart reconnects without a new scan.

## How it works
- One gateway process holds every linked number. The Worker talks to it through a Durable Object (never over the public internet); the gateway reports messages, receipts and connection changes back to the Worker, signed.
- Restarts and reconnects are automatic. A new scan (number unlinked on the phone, phone offline about 14 days, restricted or banned) needs a person with the phone: HQ and the Master Admin get an alert, and the Platform console shows a fresh QR or an 8-letter pairing code.
- Messages on a linked number look the same in the inbox; the number is labelled "Linked by QR". There is no 24-hour window and no templates on a linked number.
- Sending stays human-paced. Which packages may link a number by QR is a package feature.

## Who connects numbers (decided by Linggam, 14 Dec 2026)
Rakancode Technologies became an approved Meta Tech Provider on 14 Dec 2026, so brands can connect official numbers themselves.
- **Official numbers (Cloud API):** the brand connects them in **Settings → WhatsApp numbers** with **Connect WhatsApp** (Meta Embedded Signup: the brand signs in with Meta in Meta's own window; Rakancode never sees its password).
- **Numbers linked by QR:** the brand adds, scans and unlinks them in the same Settings page, after ticking the risk box (Business package and above; never-link list still applies).
- **Who in the brand:** people with the permission **Manage WhatsApp numbers** (`whatsapp.manage`, sensitive): the owner, Super Admins and Directors by default; others only if granted.
- **Master Admin:** keeps the Platform console as a fallback for any brand (manual connect, link, pause, unlink), always logged with a reason.

## Connect WhatsApp, built (14 Dec)

- Settings → WhatsApp numbers → **Connect WhatsApp** opens Meta's Embedded Signup (configuration in the Rakancode CRM app, 5173504279543369). Only people with "Manage WhatsApp numbers" see it.
- The browser only ever holds the one-off code and the chosen IDs. The server exchanges the code (it lives 30 seconds), reads the number with the brand's own token, subscribes our app to the WABA's webhooks, registers the number with a random six-digit PIN, and stores the number. If Meta refuses any step, nothing is stored.
- Each brand's business token and PIN are sealed with AES-256-GCM, keyed by the Worker secret `WHATSAPP_TOKEN_KEY`, and stored in `waba_tokens` and `channel_accounts.pin_cipher` (migration 0025). The database never holds them as plain text. Each sealed value is bound to its own WABA or number, so it can't be moved to another row. A WABA belongs to one workspace only.
- Sending uses the brand's own token where one exists, otherwise the server-wide `WHATSAPP_TOKEN` (numbers added from the Master Admin console).
- Coexistence numbers (a FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING finish, where the number stays on the WhatsApp Business app) are not registered.
- Meta bills message fees to the brand's own business account: the brand adds a payment method in WhatsApp Manager.
