# 0013 Mika's first contact with new form leads

21 Dec 2026. Replaces Wabot's intro message. Linggam's choices: Mika writes the message (not fixed text),
it goes out within a minute at any time of day, and with no reply there are 2 reminders, then KIV.

## What happens

- **Which leads.** A new lead from a website form or a Facebook Instant Form (source kinds `form` and
  `meta_lead_ads`) with a phone number, in a pipeline with first contact switched on (Settings → Mika →
  First contact; `pipelines.first_contact`, off by default; needs "Manage Mika"). Not leads added by hand,
  imported, or who started the chat themselves. A repeat enquiry that joins an open lead doesn't start again.
- **When.** Queued at intake (`lead_followups`), done by the every-minute cron (`/api/cron/followups`):
  step 0 at once, reminder 1 after 24 hours, reminder 2 after 72 hours, KIV after 120 hours, all counted
  from when the lead arrived.
- **From which number.** The pipeline's WhatsApp number linked by QR and connected (its lead source's
  pipeline). Reminders go from the same number. An official number is not used: it can't open a chat with
  free text without an approved template. No connected number: tried again every 10 minutes, then the
  team is told on the lead (note) after 6 tries.
- **What Mika writes.** Her first message introduces her as "Mika, <brand>'s virtual assistant", uses the
  brand and pipeline instructions (Settings → Mika) and the lead's form answers (now including the form's
  other answers, also for autopilot), and asks one simple question. Reminders don't re-introduce her and
  see her earlier messages. Same guards as autopilot: never money or grants (a neutral line is sent
  instead), and the package's monthly allowance (counted as `autopilot`). If Mika can't write (no AI,
  allowance used up), a neutral standard line is sent so the lead still hears from the brand.
- **When it stops.** The lead writes back (also clears KIV), someone from the team sends a message in the
  chat, the chat is set to "Stop" for Mika in the Inbox, the lead is won or lost, or the pipeline's switch
  is turned off. After the lead replies, autopilot (if on for the number) carries on the chat as usual.
- **KIV.** `leads.kiv_at`, a note on the lead, a "KIV since" badge on the lead page, "KIV ·" in the leads
  list and a "KIV only" filter. Cleared when the lead writes back.
- Every step is audited (`first_contact`, `first_contact_reminder`, `kiv`, and stops).
