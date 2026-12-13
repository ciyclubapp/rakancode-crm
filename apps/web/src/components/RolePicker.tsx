"use client";
// Tick roles, and for each say where it applies: the whole brand, a pipeline or country (when the package
// allows), or one or more branches. One person can hold the same role in several branches.
// Ticking Branch owner also ticks "Can see prices" (HQ can untick it).
import { useRef, useState } from "react";
import type { PickerData } from "@/lib/teamData";

const BRANCH_ROLES = new Set(["branch_owner", "branch_manager"]);

type Selected = { role: string; scope_type: string; scope_id: string | null }[];

export function RolePicker({ data, selected = [] }: { data: PickerData; selected?: Selected }) {
  const root = useRef<HTMLFieldSetElement>(null);
  const initial = new Map<string, string[]>();
  for (const s of selected) initial.set(s.role, [...(initial.get(s.role) ?? []), s.scope_type === "brand" ? "brand" : `${s.scope_type}:${s.scope_id}`]);
  const [on, setOn] = useState<Record<string, boolean>>(Object.fromEntries(data.roles.map((r) => [r.id, initial.has(r.id)])));
  // Where each role applies: "brand", "pipeline:..", "country:.." or "branches" (then the ticked branches).
  const [where, setWhere] = useState<Record<string, string>>(Object.fromEntries(data.roles.map((r) => {
    const cur = initial.get(r.id) ?? [];
    return [r.id, BRANCH_ROLES.has(r.id) || data.branchOnly || cur.some((v) => v.startsWith("unit:")) ? "branches" : cur[0] ?? "brand"];
  })));
  const [branches, setBranches] = useState<Record<string, string[]>>(Object.fromEntries(data.roles.map((r) => [r.id, (initial.get(r.id) ?? []).filter((v) => v.startsWith("unit:"))])));

  const toggleRole = (id: string, v: boolean) => {
    setOn({ ...on, [id]: v });
    if (id === "branch_owner" && v) {
      const prices = root.current?.form?.querySelector<HTMLInputElement>("input[name=can_see_prices]");
      if (prices && !prices.dataset.touched) prices.checked = true;
    }
  };
  const field = { minHeight: 40, padding: "0 8px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", color: "var(--text)", maxWidth: 280 } as const;

  return (
    <fieldset ref={root} style={{ border: 0, padding: 0, margin: 0, minWidth: 0, display: "flex", flexDirection: "column", gap: 8 }}>
      <legend style={{ padding: 0, marginBottom: 6 }}>Role(s)</legend>
      {data.roles.map((r) => {
        const branchRole = BRANCH_ROLES.has(r.id);
        const noBranches = !data.branchScopes.length;
        const unavailable = (branchRole || data.branchOnly) && noBranches;
        const choices = data.branchOnly ? [] : branchRole ? [] : data.scopes;
        const showBranches = on[r.id] && where[r.id] === "branches" && !unavailable;
        return (
          <div key={r.id} style={{ display: "flex", flexDirection: "column", gap: 8, padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 8, opacity: unavailable ? 0.55 : 1 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <label style={{ display: "flex", gap: 8, alignItems: "flex-start", flex: "1 1 220px", minHeight: 32 }}>
                <input type="checkbox" name={`role_${r.id}`} checked={!!on[r.id]} disabled={unavailable} onChange={(e) => toggleRole(r.id, e.target.checked)} style={{ marginTop: 3 }} />
                <span>
                  <b>{r.name}</b>{r.custom ? <span className="muted"> · your role</span> : null}
                  <span className="muted" style={{ display: "block", fontSize: 13 }}>{unavailable ? (data.level < 3 ? "Needs the Network package (branches)." : "Add a branch first in Settings → Branches.") : r.description}</span>
                </span>
              </label>
              {on[r.id] && !unavailable && choices.length + (noBranches ? 0 : 1) > 1 ? (
                <select aria-label={`Where ${r.name} applies`} value={where[r.id]} onChange={(e) => setWhere({ ...where, [r.id]: e.target.value })} style={field}>
                  {choices.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  {!noBranches ? <option value="branches">Branches…</option> : null}
                </select>
              ) : null}
            </div>
            {on[r.id] && !unavailable && where[r.id] !== "branches" ? <input type="hidden" name={`scope_${r.id}`} value={where[r.id] === "branches" ? "brand" : where[r.id]} /> : null}
            {showBranches ? (
              <div role="group" aria-label={`${r.name} in these branches`} style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", paddingLeft: 26 }}>
                {data.branchScopes.map((b) => {
                  const checked = branches[r.id]?.includes(b.value) ?? false;
                  return (
                    <label key={b.value} style={{ display: "inline-flex", gap: 6, alignItems: "center", minHeight: 32, fontSize: 14 }}>
                      <input type="checkbox" name={`scope_${r.id}`} value={b.value} checked={checked}
                        onChange={(e) => setBranches({ ...branches, [r.id]: e.target.checked ? [...(branches[r.id] ?? []), b.value] : (branches[r.id] ?? []).filter((x) => x !== b.value) })} />
                      {b.label}
                    </label>
                  );
                })}
                {!(branches[r.id]?.length) ? <span className="error" style={{ fontSize: 13, width: "100%" }}>Tick at least one branch.</span> : null}
              </div>
            ) : null}
          </div>
        );
      })}
      {data.level < 2 ? <span className="muted" style={{ fontSize: 13 }}>Limiting a role to one pipeline is on Business and up; branches on Network; countries on Global.</span> : null}
    </fieldset>
  );
}
