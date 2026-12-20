# 0012 Meta Instant Forms (lead ads)

16 Dec 2026. Leads from Facebook and Instagram Instant Forms come straight into the CRM, replacing the
Google Sheet step. CIY.Club runs two: the B2C parents form on the CIY.Club Malaysia Page
(facebook.com/ciyclubmy) and the B2B licensing form on the "Coding Robotics AI Education Franchise" Page.

## How it works

1. **Connect Pages** (Lead sources → "Connect Facebook Pages"; needs "Manage lead sources"). A Page admin or
   advertiser signs in with Facebook Login for Business (configuration `META_LEADS_CONFIG_ID`). The code is
   exchanged on the server for a user token, then a long-lived one; Page tokens read from it don't expire.
   Each Page the person shared and may advertise on is subscribed to our app's `leadgen` webhook, and its
   token is stored sealed with `WHATSAPP_TOKEN_KEY` (`meta_pages`). A Page belongs to one brand at a time.
2. **Give each form a pipeline.** The Page's forms are read live from Meta. Choosing a pipeline makes the
   form an ordinary lead source (kind `meta_lead_ads`, `meta_form_id`), so branch, owner role and round robin
   work as for any source. "Not taken in" closes the source.
3. **Receive.** Meta posts to `/api/meta/webhook` (signed with the app secret; verify token as WhatsApp's)
   with only the lead's id. We record it once in `meta_lead_events` (Meta resends; `leadgen_id` is unique),
   answer 200, then fetch the answers with the Page token and make the lead. Name, phone, email and country
   are picked as for website forms; every other answer is kept as a field, plus where it came from
   (`ad_campaign`, `ad_set`, `ad_name`, `ad_platform`). A lead whose person already has an open lead in that
   pipeline joins it.
4. **Nothing is lost.** A failed fetch is retried by the every-minute cron (1, 2, 5, 10, 15, 30, then 60
   minutes; 20 tries). A broken Page token marks the Page "Needs connecting again", and its leads wait until
   it is. A lead from a form with no pipeline waits as `unmapped` and is fetched when the form gets one. A
   lead with neither phone nor email is marked failed and shown as a count on the screen.
5. **Bring in last 30 days** per form: for the first connection or after a gap (Meta keeps leads 90 days).

## Permissions (Meta)

pages_show_list, pages_read_engagement, pages_manage_metadata, pages_manage_ads, leads_retrieval, and
ads_read for the ad and campaign names. For Pages the app's own people manage (CIY.Club) standard access
is enough; other brands' Pages need Meta App Review for these permissions before the app is used for them.
The Page's Leads Access settings (Meta Business Suite → Settings → Leads access) must not block the app.

## One webhook address per app

Meta sends Page webhooks for an app to one address. It points at staging now; at the live launch it moves
to live (then staging stops receiving real leads).

## Not in this step

- A first WhatsApp message to a new form lead (Wabot's intro). The lead is assigned and appears on
  Mika's Desk; the follow-up sequence is the next piece.
- Which ad a click-to-WhatsApp chat came from.

## Update 21 Dec 2026: the person chooses the Pages

Facebook shares every Page the person manages, which for a brand can be dozens of branch Pages. Connecting them all
would subscribe leads from Pages nobody asked for. So `/api/meta/connect` now only **stages** the Pages: it seals
their names and tokens in `meta_connect_sessions` (migration 0036; 30 minutes; only the person who started it) and
sends the person to `/sources?pick=<id>`. They tick Pages and press **Connect selected**, which subscribes `leadgen`,
seals each Page token in `meta_pages` and writes an audit row per Page. **Disconnect selected** does the reverse for
many Pages, one at a time, so one failure doesn't block the rest.
