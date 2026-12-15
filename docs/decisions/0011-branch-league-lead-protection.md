# 0011 Branch league and lead protection (phase 5)

15 Dec 2026. Built after Hand-offs (decision 0010). Menu "Branch league" (`league_table` feature: Network and Global). The page needs "Team and branch reports" (`reports.team`). It covers one country at a time, over the last 7, 30 or 90 days.

## League

For each open branch:
- **Leads**: leads that arrived at the branch in the period (from `lead_ownership`).
- **Reply speed**: the median time from arrival to the first message a person sent. Mika's autopilot replies don't count.
- **Followed up**: the share of arrivals older than 24 hours that got a person's message or a stage change within 24 hours.
- **Taken in time**: the share of branch hand-offs taken or answered before their clock ran out.
- **Won / lost**: among those leads, with conversion = won ÷ (won + lost).
- **Score** (0–100): 40% followed up, 30% speed (15 minutes or less = 100, a day or more = 0), 30% conversion. A measure with no data is left out of the weighting.

**Copy the winner**: Mika reads up to 6 recent chats per top branch and 4 per other branch, then writes what the top branches do differently, replies to reuse and tips per branch. Any line mentioning money or grants is dropped. The result is stored in `league_insights` for everyone with access. It counts in the monthly Mika Insights allowance (`ai_usage` kind `league`).

## Lead protection

- **Leads handed to branches**: each branch hand-off with who took it, the first reply, and whether it was followed up (a person's message or a stage change after the hand-over). "No" after 24 hours.
- **Warnings** (signs a lead was taken off the platform):
  1. A person sent the lead a phone number, WhatsApp link, email address or bank details. The brand's own numbers and its staff's CRM mobiles are excluded. This covers messages sent from the CRM and messages typed on the phone.
  2. A lead was closed at a branch with no message from the branch here since it arrived.
  3. A lead has been with a branch for 7 days or more with nothing from a person.
- **Who owned this lead**: `lead_ownership` records every change of owner or branch. A database trigger on `leads` writes it, so every path is covered. The history can't be edited or deleted. It's shown on the lead's page.

## Also fixed

Sending a message, Mika drafts and the per-chat Mika switch now check permissions against the lead's branch too. Before, branch-scoped people (such as a branch manager) couldn't reply to their own branch's leads.
