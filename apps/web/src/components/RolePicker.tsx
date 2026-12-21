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
  // Where each role applies: any number of "brand" / "pipeline:.." / "country:.." choices, and/or specific branches.
  const [picked, setPicked] = useState<Record<string, string[]>>(Object.fromEntries(data.roles.map((r) => {
    const cur = (initial.get(r.id) ?? []).filter((v) => !v.startsWith("unit:"));
    return [r.id, BRANCH_ROLES.has(r.id) || data.branchOnly ? [] : cur.length || (initial.get(r.id) ?? []).length ? cur : ["brand"]];
  })));
  const [withBranches, setWithBranches] = useState<Record<string, boolean>>(Object.fromEntries(data.roles.map((r) => {
    const cur = initial.get(r.id) ?? [];
    return [r.id, BRANCH_ROLES.has(r.id) || data.branchOnly || cur.some((v) => v.startsWith("unit:"))];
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
        const showBranches = on[r.id] && withBranches[r.id] && !unavailable;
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
            </div>
            {on[r.id] && !unavailable ? (
              <div role="group" aria-label={`Where ${r.name} applies`} style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", paddingLeft: 26 }}>
                {choices.length ? <span className="muted" style={{ fontSize: 13, width: "100%" }}>Applies to (tick one or more):</span> : null}
                {choices.map((o) => {
                  const checked = picked[r.id]?.includes(o.value) ?? false;
                  return (
                    <label key={o.value} style={{ display: "inline-flex", gap: 6, alignItems: "center", minHeight: 32, fontSize: 14 }}>
                      <input type="checkbox" checked={checked}
                        onChange={(e) => setPicked({ ...picked, [r.id]: e.target.checked ? [...(picked[r.id] ?? []), o.value] : (picked[r.id] ?? []).filter((x) => x !== o.value) })} />
                      {o.label}
                    </label>
                  );
                })}
                {!branchRole && !data.branchOnly && !noBranches ? (
                  <label style={{ display: "inline-flex", gap: 6, alignItems: "center", minHeight: 32, fontSize: 14 }}>
                    <input type="checkbox" checked={!!withBranches[r.id]} onChange={(e) => setWithBranches({ ...withBranches, [r.id]: e.target.checked })} />
                    Specific branches…
                  </label>
                ) : null}
                {(picked[r.id] ?? []).map((v) => <input key={v} type="hidden" name={`scope_${r.id}`} value={v} />)}
                {choices.length && !(picked[r.id]?.length) && !withBranches[r.id] ? <span className="error" style={{ fontSize: 13, width: "100%" }}>Tick where this role applies.</span> : null}
              </div>
            ) : null}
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
