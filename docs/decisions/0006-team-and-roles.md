# 0006 Team and roles

Date: 13 Dec 2026 · Agreed with Linggam

- Three layers: permissions (a fixed list in `packages/core/src/team.ts`), roles (bundles of permissions), and a scope per person (whole brand, pipeline, branch or country) with an optional end date.
- Every brand gets seven standard roles: Owner, Manager, Admin, Sales, Marketing, Branch manager, Viewer. Industry packs (e.g. Education and franchise network, see the project doc "Rakancode CRM: team and roles plan") come later.
- Package split: standard roles everywhere; pipeline limits and renaming from Business; custom roles and branch roles from Network; country roles and Super Admins on Global. User limits count open invitations.
- Guardrails: the Owner role is never given, changed or removed; nobody hands out sensitive access (prices, team, settings) they lack; nobody changes their own roles; every change is audited.
- Required for everyone: full name, email, mobile with country code, role(s). Optional: can see prices (per person), end date, staff ID, photo, language, available for new leads. Not collected: IC or passport numbers, address, date of birth, salary.
- Invitations are secret links (hash stored, shown once, 14 days), sent by WhatsApp or copied; the email must match on accepting. Removing someone ends access at once, keeps their history and hands their open leads to colleagues.

## Branches and Branch owners (13 Dec 2026)

- Branch owner is a standard role (Network and up, like other branch roles): a sublicensee or franchisee who runs one or more branches.
- Managing the team has a reach: brand-wide ("Invite and remove people" for the whole brand) or branch-level (a branch-scoped grant of it). A branch-level manager invites, edits and removes only people whose roles are all in their branches, and gives only branch roles in those branches whose permissions they themselves hold there, never team managing.
- A person can hold the same role in several branches (one grant per branch).
- Branch owners see prices by default (the per-person tick is on when HQ invites them); HQ can switch it off per person.

## Suspending and deleting branches (13 Dec 2026)

- Who: HQ (brand owner, Super Admin), the Master Admin (Platform console, as HQ, logged privately), and a branch's own Branch owner. Ownership is read from the role itself, so a suspended owner is still recognised.
- Suspension switches off branch-level access in loadAccess: all of it when HQ suspended the branch; all but the Branch owner's when they suspended it themselves. Only HQ resumes an HQ suspension.
- Delete is for empty branches only (history and reports stay correct); otherwise suspend or close.

## Update 15 Dec 2026: Sales see their whole pipeline

Sales used to see only the leads they owned. Linggam asked that they see every lead in their pipeline, so the standard Sales role now also holds `leads.view_pipeline` (migration 0033). What that covers follows the scope of the grant: a pipeline → that pipeline; a country → that country; a branch → that branch; brand-wide → every lead in the countries they work in. Leads they own stay visible whatever the scope. Branch roles hold the permission too, so a branch owner can keep giving Sales at their branch (nobody gives a role with more than they have). A brand that wants the old behaviour makes its own role with `leads.view_own` only.
