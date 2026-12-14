# 0010 Hand-offs (phase 5)

14 Dec 2026. Decided with Linggam.

## What

One Hand-offs queue (menu "Hand-offs", packages with `handoff_timer`: Network and Global) with two kinds:

- **From Mika:** Mika handed a chat to a person (prices, fees or grants asked, a person or a call asked for, a complaint, an auto-responder, her daily limit…). Opened by the autopilot, one open per lead.
- **To a branch:** someone with "Give leads to someone else" passes a lead to a branch from the lead page ("Pass to a branch"). The nearest open branch that hasn't had the lead is suggested: same town, then same state, then the country. A clock starts: `brands.handoff_minutes`, default **15**, set in Settings → Hand-offs. If nobody at the branch takes it or replies in time, the timer (cron every minute) moves the lead to the next nearest branch. When no branch is left, the lead goes back to HQ and to the person who passed it. Each step adds a note on the lead.

Statuses: waiting → taken ("Take it": the lead becomes the taker's and the branch clock stops) → done ("Done", or any reply to the lead from the CRM or the phone). A branch hand-off that ran out is "moved on". A newer hand-off to another branch cancels the open one.

## Who is alerted

- **From Mika:** the lead's owner. If nobody owns it, the people who may write to leads in that pipeline, branch or country (not the brand owners). If there is still nobody, the brand owners.
- **To a branch:** the people who may write to leads at that branch. If there are none, the brand owners.
- **Back to HQ:** the person who passed it.

The people alerted are stored on the hand-off (`notify`). They see it in their queue even when the lead isn't visible to them yet; taking it makes the lead theirs.

## How

- **Always:** the queue, and a red count of waiting hand-offs on the menu.
- **Email**, per brand setting (on by default), in the brand's own look.
- **WhatsApp** to the person's mobile, per brand setting (on by default). It's sent from the brand's number linked by QR (the lead's chat number first). Official numbers can't be used, because staff are outside the 24-hour window and that would need an approved template. With no connected QR number, nothing is sent by WhatsApp.

## Give to someone (14 Dec)

People with "Give leads to someone else" can give a lead to a person, from the queue ("Give to…") or the lead page ("Give to someone"). The list shows everyone who can work the lead where it is. It also shows people who work another pipeline, marked "moves to <pipeline>": the lead then moves to that pipeline (same stage by key, else its first open stage), with a note. The lead becomes theirs, any open hand-off waits for them again, and they're alerted by email and WhatsApp. Example: a Leads-pipeline enquiry about investment, given to Rosy, moves to Licensing (B2B).

## Not yet

Branch league table and lead protection (the other phase 5 items) come next.
