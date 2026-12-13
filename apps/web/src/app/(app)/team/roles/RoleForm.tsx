"use client";
import { useActionState } from "react";
import { saveRoleAction, type InviteResult } from "../actions";

export function RoleForm({ role, permissions }: {
  role?: { id: string; name: string; description: string; permissions: string[] };
  permissions: { key: string; label: string; group: string; sensitive?: boolean }[];
}) {
  const [state, action, pending] = useActionState<InviteResult | null, FormData>(saveRoleAction, null);
  const groups = [...new Set(permissions.map((p) => p.group))];
  return (
    <form action={action} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {role ? <input type="hidden" name="id" value={role.id} /> : null}
      <label className="field">Role name<input name="name" defaultValue={role?.name ?? ""} required placeholder="e.g. Telemarketer" /></label>
      <label className="field">What they do (optional)<input name="description" defaultValue={role?.description ?? ""} /></label>
      {groups.map((g) => (
        <fieldset key={g} style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="muted" style={{ padding: 0, fontSize: 13 }}>{g}</legend>
          {permissions.filter((p) => p.group === g).map((p) => (
            <label key={p.key} style={{ display: "flex", gap: 8, alignItems: "center", minHeight: 32 }}>
              <input type="checkbox" name="permission" value={p.key} defaultChecked={role?.permissions.includes(p.key)} />
              {p.label}{p.sensitive ? <span className="muted"> · sensitive</span> : null}
            </label>
          ))}
        </fieldset>
      ))}
      {state?.message ? <p className={state.ok ? "" : "error"} role={state.ok ? "status" : "alert"} style={{ margin: 0 }}>{state.message}</p> : null}
      <button className="btn primary" type="submit" disabled={pending}>{pending ? "Saving…" : role ? "Save role" : "Create role"}</button>
    </form>
  );
}
