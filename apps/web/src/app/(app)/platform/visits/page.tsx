// The private visit log: every time the Master Admin opened or changed a brand, with the reason. Brands never see it.
import { listVisits } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireMaster } from "@/lib/master";
import { PlatformNav } from "../PlatformNav";

export default async function Visits() {
  const c = await requireMaster();
  const visits = await listVisits(database(), c.user.id);
  const when = (iso: string) => new Intl.DateTimeFormat("en-MY", { timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 1000 }}>
      <PlatformNav current="visits" />
      <p className="muted" style={{ margin: 0 }}>Private to the Master Admin. Entries can't be changed or deleted.</p>
      <section className="card" style={{ padding: 0 }}>
        {visits.length === 0 ? <p className="muted" style={{ padding: 16, margin: 0 }}>No visits yet.</p> : visits.map((v) => {
          const d = (v.detail ?? {}) as { action?: string; to?: string };
          return (
            <div key={v.id} style={{ padding: "10px 16px", borderBottom: "1px solid var(--line)" }}>
              <div><b>{v.brand_name}</b> <span className="muted">· {v.mode === "write" ? (d.action === "change_package" ? `package → ${d.to}` : d.action === "change_status" ? `status → ${d.to}` : "change") : "opened (read-only)"} · {when(v.at)}</span></div>
              <div style={{ fontSize: 14 }}>{v.reason}</div>
            </div>
          );
        })}
      </section>
    </div>
  );
}
