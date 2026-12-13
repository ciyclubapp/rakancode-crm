// All brands at a glance. Facts only (name, owner, package, counts); a brand's people and leads need a support visit.
import { listBrands } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireMaster } from "@/lib/master";
import { PlatformNav } from "./PlatformNav";

const STATUS: Record<string, string> = { active: "Active", read_only: "Read-only", closed: "Closed", trial: "Trial" };

export default async function Platform() {
  const c = await requireMaster();
  const brands = await listBrands(database(), c.user.id);
  const byPkg = new Map<string, number>();
  for (const b of brands) byPkg.set(b.package_name, (byPkg.get(b.package_name) ?? 0) + 1);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 1100 }}>
      <PlatformNav current="brands" />
      <p className="muted" style={{ margin: 0 }}>{brands.length} brand{brands.length === 1 ? "" : "s"}: {[...byPkg].map(([p, n]) => `${n} ${p}`).join(", ")}</p>
      <section className="card" style={{ padding: 0 }} aria-label="Brands">
        {brands.map((b) => (
          <a key={b.id} href={`/platform/brands/${b.id}`} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "2px 12px", padding: "12px 16px", borderBottom: "1px solid var(--line)", color: "var(--text)", textDecoration: "none" }}>
            <span style={{ fontWeight: 600 }}>{b.name} <span className="muted" style={{ fontWeight: 400 }}>· {b.package_name}{b.status !== "active" ? ` · ${STATUS[b.status] ?? b.status}` : ""}</span></span>
            <span className="muted" style={{ fontSize: 13 }}>{b.countries.join(", ")}</span>
            <span className="muted" style={{ fontSize: 13 }}>{b.owner_name ?? "No owner"} · {b.owner_email ?? ""}</span>
            <span className="muted" style={{ fontSize: 13, textAlign: "right" }}>{b.people} people · {b.leads_30d} leads in 30 days</span>
          </a>
        ))}
      </section>
    </div>
  );
}
