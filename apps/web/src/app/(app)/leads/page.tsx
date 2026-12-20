// Leads: one pipeline at a time, filtered by stage, searchable; phone first.
import { withBrand, listLeads } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireContext, allowed, allowedAnywhere } from "@/lib/context";
import { addLeadAction } from "./actions";
import { ImportForm } from "./ImportForm";

type Search = Promise<{ pipeline?: string; stage?: string; q?: string; mine?: string; show?: string; kiv?: string; error?: string }>;

function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function phoneLabel(p: string | null): string {
  return p ? `+${p}` : "";
}

export default async function Leads({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const c = await requireContext();
  const data = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, async (tx) => {
    const pipelines = await tx.query<{ id: string; key: string; name: string }>("SELECT id, key, name FROM pipelines WHERE active ORDER BY position");
    const current = pipelines.find((p) => p.key === q.pipeline) ?? pipelines[0];
    if (!current) return { pipelines, current: null, stages: [], leads: [], counts: new Map<string, number>() };
    const stages = await tx.query<{ key: string; name: string; outcome: string }>("SELECT key, name, outcome FROM stages WHERE pipeline_id = $1 ORDER BY position", [current.id]);
    const all = await listLeads(tx, c.access, c.allCountries, { pipelineKey: current.key, mine: q.mine === "1", kiv: q.kiv === "1", search: q.q, outcome: q.show === "closed" ? "all" : undefined, limit: 500 });
    const counts = new Map<string, number>();
    for (const l of all) counts.set(l.stage_key, (counts.get(l.stage_key) ?? 0) + 1);
    const leads = q.stage ? all.filter((l) => l.stage_key === q.stage) : all;
    return { pipelines, current, stages, leads, counts };
  });
  const link = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { pipeline: data.current?.key, stage: q.stage, q: q.q, mine: q.mine, show: q.show, kiv: q.kiv, ...over };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    return `/leads?${p.toString()}`;
  };
  const canAdd = allowedAnywhere(c, "leads.edit") || allowedAnywhere(c, "leads.import");
  const chip = (active: boolean) => ({
    display: "inline-flex", alignItems: "center", gap: 6, minHeight: 36, padding: "0 12px", borderRadius: 999, textDecoration: "none", whiteSpace: "nowrap" as const,
    border: "1px solid var(--line)", background: active ? "var(--active)" : "var(--panel)", color: active ? "var(--active-ink)" : "var(--text)", fontWeight: active ? 600 : 500, fontSize: 14,
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 1100 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <h1 style={{ margin: 0, fontSize: 24, flex: 1 }}>Leads</h1>
        {canAdd && data.current ? (
          <details>
            <summary className="btn primary" style={{ display: "inline-flex", alignItems: "center", listStyle: "none", cursor: "pointer" }}>+ Add lead</summary>
            <form action={addLeadAction} className="card" style={{ position: "absolute", right: 24, zIndex: 5, width: "min(420px, calc(100vw - 32px))", display: "flex", flexDirection: "column", gap: 10, marginTop: 8 }}>
              <input type="hidden" name="pipeline" value={data.current.key} />
              <label className="field">Name<input name="name" required /></label>
              <label className="field">Phone<input name="phone" inputMode="tel" placeholder="e.g. 012-345 6789" /></label>
              <label className="field">Email<input name="email" type="email" /></label>
              {c.countries.length > 1 ? (
                <label className="field">Country<select name="country">{c.countries.map((k) => <option key={k}>{k}</option>)}</select></label>
              ) : null}
              <label className="field">Note<input name="note" /></label>
              <button className="btn primary" type="submit">Add to {data.current.name}</button>
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>A phone number or an email is needed. If this person is already an open lead here, the details are added to that lead.</p>
            </form>
          </details>
        ) : null}
      </div>
      {q.error ? <p className="error" role="alert" style={{ margin: 0 }}>{q.error}</p> : null}

      <nav aria-label="Pipelines" style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 2 }}>
        {data.pipelines.map((p) => <a key={p.key} href={`/leads?pipeline=${p.key}`} style={chip(p.key === data.current?.key)}>{p.name}</a>)}
      </nav>

      <form method="get" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input type="hidden" name="pipeline" value={data.current?.key ?? ""} />
        <input name="q" defaultValue={q.q ?? ""} placeholder="Search name, phone or email" aria-label="Search leads"
          style={{ flex: "1 1 220px", minHeight: 44, padding: "0 12px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", color: "var(--text)" }} />
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44 }}><input type="checkbox" name="mine" value="1" defaultChecked={q.mine === "1"} /> Mine</label>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44 }} title="No reply to Mika's first message and two reminders"><input type="checkbox" name="kiv" value="1" defaultChecked={q.kiv === "1"} /> KIV only</label>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44 }}><input type="checkbox" name="show" value="closed" defaultChecked={q.show === "closed"} /> Include won and lost</label>
        <button className="btn" type="submit">Search</button>
      </form>

      <nav aria-label="Stages" style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 2 }}>
        <a href={link({ stage: undefined })} style={chip(!q.stage)}>All <span className="muted">{[...data.counts.values()].reduce((a, b) => a + b, 0)}</span></a>
        {data.stages.filter((s) => s.outcome === "open" || q.show === "closed").map((s) => (
          <a key={s.key} href={link({ stage: s.key })} style={chip(q.stage === s.key)}>{s.name} <span className="muted">{data.counts.get(s.key) ?? 0}</span></a>
        ))}
      </nav>

      <section className="card" style={{ padding: 0 }} aria-label="Lead list">
        {data.leads.length === 0 ? (
          <p className="muted" style={{ padding: 18, margin: 0 }}>
            {data.current ? "No leads here yet. They appear as soon as a form, an import or a person adds one." : "No pipelines yet."}
          </p>
        ) : data.leads.map((l) => (
          <a key={l.id} href={`/leads/${l.id}`} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "2px 12px", padding: "12px 16px", borderBottom: "1px solid var(--line)", color: "var(--text)", textDecoration: "none" }}>
            <span style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.name || phoneLabel(l.phone) || l.email || (l.whatsapp_username ? `@${l.whatsapp_username}` : "WhatsApp user")}</span>
            <span className="muted" style={{ fontSize: 13 }}>{ago(l.last_activity_at)}</span>
            <span className="muted" style={{ fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {l.kiv_at ? "KIV · " : ""}{l.stage_name} · {l.owner_name ?? "Nobody yet"}{l.source_name ? ` · ${l.source_name}` : ""}
            </span>
            <span className="muted" style={{ fontSize: 13 }}>{l.country_code}</span>
          </a>
        ))}
      </section>

      {allowedAnywhere(c, "leads.import") && data.current ? <ImportForm pipelineKey={data.current.key} pipelineName={data.current.name} /> : null}
    </div>
  );
}
