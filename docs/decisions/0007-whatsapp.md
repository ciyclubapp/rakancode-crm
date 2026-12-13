# 0007 WhatsApp through the official Cloud API

Date: 13 Dec 2026. Status: accepted.

## Decision

- Messages go through Meta's WhatsApp Cloud API only. No QR-linked or unofficial senders; a Meta Verified number is never linked by QR.
- Rakancode is a Meta Tech Provider. Phase 3 connects numbers by hand in the Master Admin console (phone number ID and WABA ID); Embedded Signup, where brands connect their own numbers, comes after App Review.
- One app-level system user token, app secret and verify token per deployment, entered as Worker secrets by a person.
- One webhook address for every brand. The phone number ID in each webhook names the number, and a narrow database function maps it to its brand before anything is written; statuses find their brand through the message id.
- Outgoing messages are written as "sending" first, then Meta is called outside any transaction, then marked sent or failed. Nothing a person sends disappears silently.
- Free text only inside 24 hours of the contact's last message; otherwise approved templates. Templates are read from Meta when a thread opens.
- The Inbox shows only conversations whose lead the person may see (the same rule as the Leads screen).

## WhatsApp usernames (13 Dec 2026)

Meta's business-scoped user ID (BSUID, e.g. `MY.1349…`) is stored on leads and conversations next to the phone. It is the first thing we match on, because it is always present while the phone can be hidden. We send by phone when we know it and by user ID (`recipient`) otherwise, never both. Leads may now have only a user ID. One-tap and zero-tap authentication templates need a phone number (we don't send those).

## Later

Media download and sending, Embedded Signup, push updates in place of 5-second refresh, Mika's replies (phase 4, with the money guard).
