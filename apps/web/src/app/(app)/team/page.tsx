// Team: who is in, their roles and limits, open invitations, and inviting someone new.
import { withBrand, listLeads, leadStatuses, can, type LeadStatus, listTeam, listInvitations, teamReach, type TeamMember, type PendingInvitation } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireContext, allowed } from "@/lib/context";
import { pickerData } from "@/lib/teamData";
import { LEAD_COLOURS, LEAD_STATUS } from "@/components/LeadStatus";
import { RolePicker } from "@/components/RolePicker";
import { PhoneInput } from "@/components/PhoneInput";
import { InviteForm, NewLinkButton } from "./InviteForm";
import { revokeAction } from "./actions";

function Avatar({ name, photo }: { name: string; photo: string | null }) {
  if (photo) return <img src={photo} alt="" width={40} height={40} style={{ borderRadius: "50%", objectFit: "cover", flex: "none" }} />;
  return <span aria-hidden="true" style={{ width: 40, height: 40, borderRadius: "50%", background: "var(--soft)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 600, flex: "none" }}>
    {name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}</span>;
}

/** One coloured bar: how a person's leads stand. */
function LeadBar({ statuses }: { statuses: LeadStatus[] }) {
  const parts = LEAD_COLOURS.map((c) => ({ ...LEAD_STATUS[c], c, n: statuses.filter((s) => s.colour === c).length })).filter((p) => p.n);
  return (
    <span className="lbar" role="img" aria-label={parts.map((p) => `${p.label}: ${p.n}`).join(", ")}>
      {parts.map((p) => <span key={p.c} title={`${p.label}: ${p.n}`} style={{ flex: `${p.n} 1 0`, background: p.color, color: p.ink }}>{p.n}</span>)}
    </span>
  );
}

export default async function Team({ searchParams }: { searchParams: Promise<{ removed?: string }> }) {
  const { removed } = await searchParams;
  const c = await requireContext();
  // Brand-wide managers see and manage everyone; a Branch owner, the people in their branches.
  const reach = teamReach(c.access);
  const manage = !!reach;
  const inReach = (grants: { scope_type: string; scope_id: string | null }[]) =>
    !reach || reach.all || (grants.length > 0 && grants.every((g) => g.scope_type === "unit" && !!g.scope_id && reach.units.has(g.scope_id)));
  // Bars for everyone only for managers who see all leads (of the brand, or of their countries); others see their own
  // bar, since a colleague's would leave out the leads they can't see.
  const seesAll = can(c.access, "leads.view_all") || c.countries.some((country) => can(c.access, "leads.view_all", { country }));
  const data = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, async (tx) => ({
    bars: await (async () => {
      const leads = await listLeads(tx, c.access, c.allCountries, { outcome: "recent", mine: !seesAll, limit: 2000 });
      const status = await leadStatuses(tx, c.brand.id, leads.map((l) => l.id));
      const by = new Map<string, LeadStatus[]>();
      for (const l of leads) { const s = status.get(l.id); if (s && l.owner_membership_id) by.set(l.owner_membership_id, [...(by.get(l.owner_membership_id) ?? []), s]); }
      return by;
    })(),
    team: await listTeam(tx, c.brand.id),
    invitations: manage ? (await listInvitations(tx, c.brand.id)).filter((i: PendingInvitation) => inReach(i.roles)) : [],
    picker: await pickerData(tx, c.brand.id, c.access),
    limits: (await tx.query<{ limits: Record<string, number | null> }>("SELECT p.limits FROM brands b JOIN packages p ON p.id = b.package_id WHERE b.id = $1", [c.brand.id]))[0]!.limits,
  }));
  const canOpen = (m: TeamMember) => m.membership_id === c.access.membershipId || (manage && !m.is_owner && inReach(m.roles)) || (!!reach?.all);
  const roleName = new Map(data.picker.roles.map((r) => [r.id, r.name]));
  const maxUsers = data.limits.users;
  const used = data.team.length + data.invitations.filter((i) => !i.expired).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 1000 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <h1 style={{ margin: 0, fontSize: 24, flex: 1 }}>Team</h1>
        <a className="btn" href="/team/roles">Roles</a>
        <a className="btn" href="/profile">My profile</a>
      </div>
      <p className="muted" style={{ margin: 0 }}>{used} of {maxUsers ?? "unlimited"} people{maxUsers ? " on your package (open invitations count)" : ""}.</p>
      {removed ? <p role="status" style={{ margin: 0 }}>Removed. {removed} open lead{removed === "1" ? " was" : "s were"} handed to colleagues.</p> : null}

      <section className="card" style={{ padding: 0 }} aria-label="People">
        {data.team.map((m) => { const bar = data.bars.get(m.membership_id) ?? []; const mika = bar.filter((x) => x.tag === "mika").length; return (
          <div key={m.membership_id} style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px", alignItems: "center", padding: "12px 16px", borderBottom: "1px solid var(--line)" }}>
          <a href={canOpen(m) ? `/team/${m.membership_id}` : undefined}
            data-manageable={canOpen(m) ? "1" : undefined}
            style={{ flex: "1 1 320px", minWidth: 0, display: "flex", gap: 12, alignItems: "center", color: "var(--text)", textDecoration: "none" }}>
            <Avatar name={m.full_name ?? m.email} photo={m.photo} />
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ fontWeight: 600, display: "block" }}>{m.full_name ?? m.email}{m.staff_id ? <span className="muted"> · {m.staff_id}</span> : null}</span>
              <span className="muted" style={{ fontSize: 13, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {m.is_owner ? "Owner" : m.roles.map((r) => r.name + (r.scope_name ? ` (${r.scope_name})` : "")).join(", ") || "No role"}
                {m.can_see_prices && !m.is_owner ? " · sees prices" : ""}{m.ends_on ? ` · until ${m.ends_on}` : ""}
              </span>
              <span className="muted" style={{ fontSize: 13, display: "block" }}>{m.mobile ? `+${m.mobile}` : "no mobile"} · {m.email}</span>
            </span>
          </a>
          {bar.length ? (
            <a href={`/leads?view=person&person=${m.membership_id}`} aria-label={`Leads of ${m.full_name ?? m.email}`} style={{ flex: "2 1 300px", display: "flex", gap: 14, alignItems: "center", color: "var(--text)", textDecoration: "none" }}>
              <LeadBar statuses={bar} />
              <span className="muted" style={{ fontSize: 13, textAlign: "right", minWidth: 84 }}>
                <span style={{ display: "block" }}>{bar.length} lead{bar.length === 1 ? "" : "s"}</span>
                {mika ? <span className="ltag mika">{mika} with Mika</span> : null}
                {!m.available_for_leads ? <span style={{ display: "block" }}>not taking new leads</span> : null}
              </span>
            </a>
          ) : (
            <span className="muted" style={{ fontSize: 13, textAlign: "right" }}>
              {m.open_leads} open lead{m.open_leads === 1 ? "" : "s"}{!m.available_for_leads ? <><br />not taking new leads</> : null}
            </span>
          )}
          </div>
        ); })}
      </section>
      {data.bars.size ? (
        <p className="muted" style={{ margin: 0, display: "flex", flexWrap: "wrap", gap: "6px 18px", fontSize: 13 }}>
          {LEAD_COLOURS.map((k) => <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 7 }}><span aria-hidden="true" style={{ width: 14, height: 14, borderRadius: 4, background: LEAD_STATUS[k].color }} />{LEAD_STATUS[k].label}</span>)}
        </p>
      ) : null}

      {manage && data.invitations.length ? (
        <section className="card" aria-label="Open invitations">
          <h2 style={{ marginTop: 0, fontSize: 16 }}>Invited, not joined yet</h2>
          {data.invitations.map((i) => (
            <div key={i.id} style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", padding: "8px 0", borderTop: "1px solid var(--line)" }}>
              <span style={{ flex: "1 1 240px" }}>
                <b>{i.full_name}</b> <span className="muted">· {i.email} · {i.roles.map((r) => roleName.get(r.role) ?? r.role).join(", ")}</span>
                {i.expired ? <span className="error"> · link expired</span> : null}
              </span>
              <NewLinkButton invitationId={i.id} />
              <form action={revokeAction.bind(null, i.id)}><button className="btn" type="submit">Cancel</button></form>
            </div>
          ))}
        </section>
      ) : null}

      {manage ? (
        <details open={data.team.length < 2}>
          <summary className="btn primary" style={{ display: "inline-flex", alignItems: "center", listStyle: "none", cursor: "pointer" }}>+ Invite someone</summary>
          <div style={{ marginTop: 10 }}>
            <InviteForm>
              <h2 style={{ margin: 0, fontSize: 16 }}>Invite someone</h2>
              <label className="field">Full name<input name="full_name" required autoComplete="off" /></label>
              <label className="field">Email<input name="email" type="email" required autoComplete="off" /></label>
              <PhoneInput name="mobile" label="Mobile number" />
              <RolePicker data={data.picker} />
              <details>
                <summary style={{ cursor: "pointer", minHeight: 32 }}>More options</summary>
                <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 8 }}>
                  {allowed(c, "prices.see") ? <label style={{ display: "flex", gap: 8, alignItems: "center", minHeight: 32 }}><input type="checkbox" name="can_see_prices" /> Can see prices and proposal amounts <span className="muted" style={{ fontSize: 13 }}>(on by default for Branch owners)</span></label> : null}
                  <label className="field">End date (optional, for temporary staff)<input type="date" name="ends_on" /></label>
                  <label className="field">Staff ID (optional)<input name="staff_id" placeholder="e.g. 6017" /></label>
                </div>
              </details>
            </InviteForm>
          </div>
        </details>
      ) : null}
    </div>
  );
}
