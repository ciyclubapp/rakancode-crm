# 0006 Team and roles

Date: 13 Dec 2026 · Agreed with Linggam

- Three layers: permissions (a fixed list in `packages/core/src/team.ts`), roles (bundles of permissions), and a scope per person (whole brand, pipeline, branch or country) with an optional end date.
- Every brand gets seven standard roles: Owner, Manager, Admin, Sales, Marketing, Branch manager, Viewer. Industry packs (e.g. Education and franchise network, see the project doc "Rakancode CRM: team and roles plan") come later.
- Package split: standard roles everywhere; pipeline limits and renaming from Business; custom roles and branch roles from Network; country roles and Super Admins on Global. User limits count open invitations.
- Guardrails: the Owner role is never given, changed or removed; nobody hands out sensitive access (prices, team, settings) they lack; nobody changes their own roles; every change is audited.
- Required for everyone: full name, email, mobile with country code, role(s). Optional: can see prices (per person), end date, staff ID, photo, language, available for new leads. Not collected: IC or passport numbers, address, date of birth, salary.
- Invitations are secret links (hash stored, shown once, 14 days), sent by WhatsApp or copied; the email must match on accepting. Removing someone ends access at once, keeps their history and hands their open leads to colleagues.
