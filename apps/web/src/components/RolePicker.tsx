// Tick roles; each ticked role can be limited to a pipeline, branch or country when the package allows.
import type { PickerData } from "@/lib/teamData";

export function RolePicker({ data, selected = [] }: { data: PickerData; selected?: { role: string; scope_type: string; scope_id: string | null }[] }) {
  const current = new Map(selected.map((s) => [s.role, s.scope_type === "brand" ? "brand" : `${s.scope_type}:${s.scope_id}`]));
  return (
    <fieldset style={{ border: 0, padding: 0, margin: 0, minWidth: 0, display: "flex", flexDirection: "column", gap: 8 }}>
      <legend style={{ padding: 0, marginBottom: 6 }}>Role(s)</legend>
      {data.roles.map((r) => {
        const options = r.id === "branch_manager" ? data.branchScopes : data.scopes;
        const unavailable = r.id === "branch_manager" && !data.branchScopes.length;
        return (
          <div key={r.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 8, opacity: unavailable ? 0.55 : 1 }}>
            <label style={{ display: "flex", gap: 8, alignItems: "flex-start", flex: "1 1 220px", minHeight: 32 }}>
              <input type="checkbox" name={`role_${r.id}`} defaultChecked={current.has(r.id)} disabled={unavailable} style={{ marginTop: 3 }} />
              <span>
                <b>{r.name}</b>{r.custom ? <span className="muted"> · your role</span> : null}
                <span className="muted" style={{ display: "block", fontSize: 13 }}>{unavailable ? "Needs the Network package (branches)." : r.description}</span>
              </span>
            </label>
            {!unavailable && options.length > 1 ? (
              <select name={`scope_${r.id}`} defaultValue={current.get(r.id) ?? options[0]!.value} aria-label={`Limit ${r.name} to`}
                style={{ minHeight: 40, padding: "0 8px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", color: "var(--text)", maxWidth: 260 }}>
                {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            ) : !unavailable && options[0] ? <input type="hidden" name={`scope_${r.id}`} value={options[0].value} /> : null}
          </div>
        );
      })}
      {data.level < 2 ? <span className="muted" style={{ fontSize: 13 }}>Limiting a role to one pipeline is on Business and up; branches on Network; countries on Global.</span> : null}
    </fieldset>
  );
}
