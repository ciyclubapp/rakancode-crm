# 0005 Leads: pipelines as data, one open lead per person, nothing overwritten

Date: 12 Dec 2026

- Pipelines, stages and their extra fields are rows per brand, not code. Templates in `packages/core/src/leads.ts` create them: every brand starts with "basic"; CIY.Club uses `ciyclub_b2b`, `ciyclub_b2c` and `ciyclub_coach` (the old system's stages and fields).
- A person has at most one open lead per pipeline, found by phone (digits with country code) or email. A repeat enquiry joins that lead, is recorded on its timeline, and only fills empty fields: what the team already knows is never overwritten by a form. Once a lead is won or lost, a new enquiry starts a new lead.
- Form fields that the pipeline does not define are kept under `fields.extra`, never dropped.
- A new lead goes to someone holding the stage's (or source's) role in that branch, then country, then brand-wide, least busy first; if nobody holds it, to the brand owner.
- Secret links: only the SHA-256 of the token is stored, the token is shown once, a new link replaces the old one. `source_for_link()` is the only thing that reads a source without a brand chosen, and it returns only the source and brand ids.
- Leads are never refused for being over the package's monthly lead count; how overage is handled is decided with subscriptions (Phase 6).
