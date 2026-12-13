// Settings → Branches: every centre with its owners, managers, people and open leads; add or change one.
// People are assigned in Team (pick a role, then tick its branches).
import { BRANCH_TYPES, BRANCH_STATUSES, type BranchRow } from "@rakancode/core";
import { PhoneInput, splitPhone } from "@/components/PhoneInput";

const field = { minHeight: 44, padding: "0 12px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", color: "var(--text)", width: "100%" } as const;

function BranchFields({ b, countries }: { b?: BranchRow; countries: { code: string; name: string }[] }) {
  const phone = splitPhone(b?.contact_phone ?? null);
  const isHq = b?.type === "hq";
  return (
    <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
      <label className="field">Name<input name="name" defaultValue={b?.name ?? ""} required minLength={2} maxLength={80} placeholder="CIY.Club Cheras" /></label>
      <label className="field">Type
        {isHq ? <><input type="hidden" name="type" value="hq" /><input value="HQ" disabled style={field} /></> : (
          <select name="type" defaultValue={b?.type ?? "partner"} style={field}>
            {Object.entries(BRANCH_TYPES).filter(([k]) => k !== "hq").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        )}
      </label>
      <label className="field">Status
        <select name="status" defaultValue={b?.status ?? "open"} style={field}>
          {Object.entries(BRANCH_STATUSES).filter(([k]) => !(isHq && k === "closed")).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      {countries.length > 1 ? (
        <label className="field">Country
          <select name="country" defaultValue={b?.country_code ?? countries[0]!.code} style={field}>
            {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </select>
        </label>
      ) : <input type="hidden" name="country" value={b?.country_code ?? countries[0]?.code ?? ""} />}
      <label className="field">Town<input name="town" defaultValue={b?.town ?? ""} maxLength={80} placeholder="Cheras" /></label>
      <label className="field">State<input name="state" defaultValue={b?.state ?? ""} maxLength={80} placeholder="Selangor" /></label>
      <label className="field">Postcode<input name="postcode" defaultValue={b?.postcode ?? ""} maxLength={12} inputMode="numeric" /></label>
      <div style={{ gridColumn: "1 / -1" }}><label className="field">Address (optional)<input name="address" defaultValue={b?.address ?? ""} maxLength={300} /></label></div>
      <div style={{ gridColumn: "1 / -1" }}><PhoneInput name="contact_phone" label="Contact number (optional)" defaultCode={phone.code} defaultNumber={phone.number} required={false} /></div>
    </div>
  );
}

export function Branches({ branches, countries, canEdit, action, limit, level }: {
  branches: BranchRow[]; countries: { code: string; name: string }[]; canEdit: boolean;
  action: (f: FormData) => Promise<void>; limit: number | null; level: number;
}) {
  const used = branches.filter((b) => b.type !== "hq" && b.status !== "closed").length;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <p className="muted" style={{ margin: 0, fontSize: 14 }}>
        {used} of {limit ?? "unlimited"} branches on your package (besides HQ). To put people in a branch, go to <a href="/team">Team</a>, pick a role and tick its branches; one person can be in several.
        {level < 3 ? " Branch roles need the Network package or higher." : ""}
      </p>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
        {branches.map((b) => (
          <li key={b.id}>
            <details className="set" style={{ borderRadius: 12 }}>
              <summary>
                <span className="set-title" style={{ fontSize: "1rem" }}>{b.name} <span className="chip plain" style={{ marginLeft: 6 }}>{BRANCH_TYPES[b.type] ?? b.type}</span>{b.status !== "open" ? <span className={`chip ${b.status === "closed" ? "lost" : "new"}`} style={{ marginLeft: 6 }}>{BRANCH_STATUSES[b.status]}</span> : null}</span>
                <span className="set-sub">
                  {[b.owners.length ? `Owner: ${b.owners.join(", ")}` : null, b.managers.length ? `Manager: ${b.managers.join(", ")}` : null,
                    `${b.people} ${b.people === 1 ? "person" : "people"}`, `${b.open_leads} open lead${b.open_leads === 1 ? "" : "s"}`, [b.town, b.state].filter(Boolean).join(", ") || null].filter(Boolean).join(" · ")}
                </span>
              </summary>
              <div className="set-body">
                {canEdit ? (
                  <form action={action} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <input type="hidden" name="id" value={b.id} />
                    <BranchFields b={b} countries={countries} />
                    <button className="btn primary" type="submit" style={{ alignSelf: "flex-start" }}>Save branch</button>
                  </form>
                ) : (
                  <p className="muted" style={{ margin: 0 }}>{[b.address, b.postcode, b.contact_phone ? `+${b.contact_phone}` : null].filter(Boolean).join(" · ") || "No address or contact yet."}</p>
                )}
              </div>
            </details>
          </li>
        ))}
      </ul>
      {canEdit ? (
        <details className="set" style={{ borderRadius: 12 }}>
          <summary><span className="set-title" style={{ fontSize: "1rem" }}>+ Add a branch</span><span className="set-sub">A centre run by HQ, a sublicensee or a franchise</span></summary>
          <div className="set-body">
            <form action={action} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <BranchFields countries={countries} />
              <button className="btn primary" type="submit" style={{ alignSelf: "flex-start" }}>Add branch</button>
            </form>
          </div>
        </details>
      ) : null}
    </div>
  );
}
