// Roles: what each one can do, the brand's own names for them, and the brand's own roles.
import { withBrand, listRoles, packageLevel, PERMISSIONS } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireContext, allowed } from "@/lib/context";
import { renameRoleAction } from "../actions";
import { RoleForm } from "./RoleForm";

export default async function Roles({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const c = await requireContext();
  const { roles, level } = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, async (tx) => ({
    roles: await listRoles(tx, c.brand.id), level: await packageLevel(tx, c.brand.id),
  }));
  const label = new Map(PERMISSIONS.map((p) => [p.key, p.label]));
  const canRename = level >= 2 && allowed(c, "settings.manage");
  const canCustom = level >= 3 && allowed(c, "users.manage");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 900 }}>
      <a href="/team" className="muted" style={{ textDecoration: "none" }}>← Team</a>
      <h1 style={{ margin: 0, fontSize: 24 }}>Roles</h1>
      {error ? <p className="error" role="alert" style={{ margin: 0 }}>{error}</p> : null}
      <p className="muted" style={{ margin: 0 }}>
        {level < 2 ? "Upgrade to Business to rename roles, and to Network to create your own." : level < 3 ? "You can rename the standard roles. Upgrade to Network to create your own." : "Rename the standard roles or create your own."}
      </p>
      <section className="card" style={{ padding: 0 }}>
        {roles.map((r) => (
          <div key={r.id} style={{ padding: "12px 16px", borderBottom: "1px solid var(--line)", display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <b style={{ flex: 1 }}>{r.name}{r.name !== r.standard_name && !r.custom ? <span className="muted"> · standard name {r.standard_name}</span> : null}{r.custom ? <span className="muted"> · your role</span> : null}</b>
              {canRename && !r.custom && r.id !== "owner" ? (
                <form action={renameRoleAction.bind(null, r.id)} style={{ display: "flex", gap: 6 }}>
                  <input name="label" defaultValue={r.name !== r.standard_name ? r.name : ""} placeholder={`Rename ${r.standard_name}`} aria-label={`Rename ${r.standard_name}`}
                    style={{ minHeight: 40, padding: "0 10px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", color: "var(--text)", width: 200 }} />
                  <button className="btn" type="submit">Save</button>
                </form>
              ) : null}
            </div>
            <span className="muted" style={{ fontSize: 14 }}>
              {r.id === "owner" ? "Everything, including package and billing." : r.permissions.map((p) => label.get(p) ?? p).join(" · ")}
            </span>
            {canCustom && r.custom ? (
              <details><summary style={{ cursor: "pointer" }}>Edit</summary><div style={{ marginTop: 8 }}><RoleForm role={r} permissions={PERMISSIONS} /></div></details>
            ) : null}
          </div>
        ))}
      </section>
      {canCustom ? (
        <details className="card"><summary style={{ cursor: "pointer", fontWeight: 600 }}>+ Create a role</summary><div style={{ marginTop: 10 }}><RoleForm permissions={PERMISSIONS} /></div></details>
      ) : null}
    </div>
  );
}
