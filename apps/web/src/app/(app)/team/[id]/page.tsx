// One person: details, roles and limits, prices, end date, availability; remove.
import { notFound } from "next/navigation";
import { withBrand, listTeam, teamReach } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireContext, allowed } from "@/lib/context";
import { pickerData } from "@/lib/teamData";
import { RolePicker } from "@/components/RolePicker";
import { PhoneInput, splitPhone } from "@/components/PhoneInput";
import { MemberForm, RemoveButton } from "./MemberForm";

export default async function Member({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = await requireContext();
  const reach = teamReach(c.access);
  const self = id === c.access.membershipId;
  if (!reach && !self) notFound();
  const data = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, async (tx) => ({
    m: (await listTeam(tx, c.brand.id)).find((x) => x.membership_id === id),
    picker: await pickerData(tx, c.brand.id, c.access),
  }));
  const m = data.m;
  if (!m) notFound();
  // A Branch owner manages only people whose roles are all in their branches.
  const manage = !!reach && (reach.all || (m.roles.length > 0 && m.roles.every((g) => g.scope_type === "unit" && !!g.scope_id && reach.units.has(g.scope_id))));
  if (!manage && !self) notFound();
  const phone = splitPhone(m.mobile);
  const editRoles = manage && !self && !m.is_owner;
  const pricesEditable = manage && !m.is_owner && !self && allowed(c, "prices.see");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 720 }}>
      <a href="/team" className="muted" style={{ textDecoration: "none" }}>← Team</a>
      <h1 style={{ margin: 0, fontSize: 22 }}>{m.full_name ?? m.email}</h1>
      <p className="muted" style={{ margin: 0 }}>{m.email}{m.staff_id ? ` · Staff ID ${m.staff_id}` : ""} · {m.open_leads} open lead{m.open_leads === 1 ? "" : "s"}</p>
      <MemberForm membershipId={m.membership_id}>
        <label className="field">Full name<input name="full_name" defaultValue={m.full_name ?? ""} required /></label>
        <PhoneInput name="mobile" label="Mobile number" defaultCode={phone.code} defaultNumber={phone.number} />
        <label style={{ display: "flex", gap: 8, alignItems: "center", minHeight: 32 }}>
          <input type="checkbox" name="available_for_leads" defaultChecked={m.available_for_leads} /> Available for new leads (switch off during leave)
        </label>
        {editRoles ? (
          <>
            <input type="hidden" name="edit_roles" value="1" />
            <RolePicker data={data.picker} selected={m.roles} />
            <label className="field">End date (optional)<input type="date" name="ends_on" defaultValue={m.ends_on ?? ""} /></label>
          </>
        ) : (
          <p className="muted" style={{ margin: 0 }}>Roles: {m.is_owner ? "Owner" : m.roles.map((r) => r.name + (r.scope_name ? ` (${r.scope_name})` : "")).join(", ")}{self && !m.is_owner ? ". Ask a manager to change your roles." : ""}</p>
        )}
        {pricesEditable ? (
          <>
            <input type="hidden" name="prices_editable" value="1" />
            <label style={{ display: "flex", gap: 8, alignItems: "center", minHeight: 32 }}><input type="checkbox" name="can_see_prices" defaultChecked={m.can_see_prices} /> Can see prices and proposal amounts</label>
          </>
        ) : null}
      </MemberForm>
      {editRoles ? <section className="card"><RemoveButton membershipId={m.membership_id} name={m.full_name ?? m.email} openLeads={m.open_leads} /></section> : null}
    </div>
  );
}
