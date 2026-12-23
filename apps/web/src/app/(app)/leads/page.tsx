// Leads: one pipeline at a time, filtered by stage, searchable; phone first. Or every pipeline, by person.
import { withBrand, listLeads, leadStatuses, LEAD_COLOUR_ORDER, type LeadRow } from "@rakancode/core";
import { LEAD_STATUS, LeadDot, LeadTagChip } from "@/components/LeadStatus";
import { ByPerson, type PersonLeads } from "./ByPerson";
import { database } from "@/lib/db";
import { requireContext, allowed, allowedAnywhere } from "@/lib/context";
import { addLeadAction } from "./actions";
import { ImportForm } from "./ImportForm";

type Search = Promise<{ pipeline?: string; stage?: string; q?: string; mine?: string; show?: string; kiv?: string; error?: string; view?: string; person?: string }>;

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

const leadLabel = (l: LeadRow) => l.name || phoneLabel(l.phone) || l.email || (l.whatsapp_username ? `@${l.whatsapp_username}` : "WhatsApp user");
const MOST = 2000;

function Views({ view }: { view: "list" | "person" }) {
  return (
    <nav className="seg" aria-label="How to show leads">
      <a href="/leads" aria-current={view === "list" ? "page" : undefined}>List</a>
      <a href="/leads?view=person" aria-current={view === "person" ? "page" : undefined}>By person</a>
    </nav>
  );
}

/** Every lead this person may see, under its owner. Their own come first, then whoever has most late, then most waiting. */
async function PersonView({ person }: { person: string | null }) {
  const c = await requireContext();
  const { rows, people } = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, async (tx) => {
    const rows = await listLeads(tx, c.access, c.allCountries, { outcome: "recent", limit: MOST });
    const status = await leadStatuses(tx, c.brand.id, rows.map((l) => l.id));
    const members = await tx.query<{ id: string; photo: string | null; roles: string | null }>(
      `SELECT m.id, m.photo, CASE WHEN m.is_owner THEN 'Owner' ELSE (SELECT string_agg(DISTINCT coalesce(rl.label, r.name), ', ') FROM role_assignments a JOIN roles r ON r.id = a.role_id
                LEFT JOIN role_labels rl ON rl.brand_id = a.brand_id AND rl.role_id = a.role_id WHERE a.membership_id = m.id AND a.ended_at IS NULL) END AS roles
         FROM memberships m WHERE m.brand_id = $1`, [c.brand.id]);
    const about = new Map(members.map((m) => [m.id, m]));
    const groups = new Map<string, PersonLeads>();
    for (const l of rows) {
      const s = status.get(l.id);
      if (!s) continue;
      const id = l.owner_membership_id ?? "nobody";
      if (!groups.has(id)) groups.set(id, { id, name: l.owner_name ?? "Nobody yet", note: l.owner_membership_id ? about.get(id)?.roles ?? "" : "These leads have no owner", photo: about.get(id)?.photo ?? null, leads: [] });
      groups.get(id)!.leads.push({ id: l.id, name: leadLabel(l), stage: `${l.stage_name} · ${l.pipeline_name}`, ...s });
    }
    const n = (p: PersonLeads, colour: string) => p.leads.filter((l) => l.colour === colour).length;
    const mine = (p: PersonLeads) => (p.id === c.access.membershipId ? 1 : 0);
    const people = [...groups.values()].sort((a, b) => mine(b) - mine(a) || n(b, "late") - n(a, "late") || n(b, "act") - n(a, "act") || a.name.localeCompare(b.name));
    for (const p of people) p.leads.sort((a, b) => LEAD_COLOUR_ORDER.indexOf(a.colour) - LEAD_COLOUR_ORDER.indexOf(b.colour));
    return { rows, people };
  });
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 1100 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <h1 style={{ margin: 0, fontSize: 24, flex: 1 }}>Leads</h1>
        <Views view="person" />
      </div>
      <ByPerson people={people} only={person && people.some((p) => p.id === person) ? person : null} />
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>Won and lost leads stay here for 30 days.{rows.length === MOST ? ` Showing the ${MOST} most recent leads.` : ""}</p>
    </div>
  );
}

export default async function Leads({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  if (q.view === "person") return <PersonView person={q.person ?? null} />;
  const c = await requireContext();
  const data = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, async (tx) => {
    const pipelines = await tx.query<{ id: string; key: string; name: string }>("SELECT id, key, name FROM pipelines WHERE active ORDER BY position");
    const current = pipelines.find((p) => p.key === q.pipeline) ?? pipelines[0];
    if (!current) return { pipelines, current: null, stages: [], leads: [], counts: new Map<string, number>(), status: new Map() as Awaited<ReturnType<typeof leadStatuses>> };
    const stages = await tx.query<{ key: string; name: string; outcome: string }>("SELECT key, name, outcome FROM stages WHERE pipeline_id = $1 ORDER BY position", [current.id]);
    const all = await listLeads(tx, c.access, c.allCountries, { pipelineKey: current.key, mine: q.mine === "1", kiv: q.kiv === "1", search: q.q, outcome: q.show === "closed" ? "all" : undefined, limit: 500 });
    const counts = new Map<string, number>();
    for (const l of all) counts.set(l.stage_key, (counts.get(l.stage_key) ?? 0) + 1);
    const leads = q.stage ? all.filter((l) => l.stage_key === q.stage) : [...all];
    const status = await leadStatuses(tx, c.brand.id, leads.map((l) => l.id));
    // Most urgent first; within a colour, the latest activity first (as they came).
    const rank = (l: LeadRow) => LEAD_COLOUR_ORDER.indexOf(status.get(l.id)?.colour ?? "lost");
    leads.sort((a, b) => rank(a) - rank(b));
    return { pipelines, current, stages, leads, counts, status };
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
        <Views view="list" />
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
        ) : data.leads.map((l) => {
          const st = data.status.get(l.id);
          return (
            <a key={l.id} href={`/leads/${l.id}`} style={{ display: "grid", gridTemplateColumns: "auto 1fr auto", alignItems: "center", gap: "2px 12px", padding: "12px 16px", borderBottom: "1px solid var(--line)", color: "var(--text)", textDecoration: "none" }}>
              <span style={{ gridRow: "span 2" }}>{st ? <LeadDot colour={st.colour} size={26} /> : null}</span>
              <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                <span style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{leadLabel(l)}</span>
                {st ? <LeadTagChip tag={st.tag} /> : null}
              </span>
              <span style={{ fontSize: 13, fontWeight: 600, textAlign: "right" }} title={st?.why}>{st ? LEAD_STATUS[st.colour].label : ""}</span>
              <span className="muted" style={{ fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {l.stage_name} · {l.owner_name ?? "Nobody yet"}{l.source_name ? ` · ${l.source_name}` : ""}
              </span>
              <span className="muted" style={{ fontSize: 13, textAlign: "right" }}>{ago(l.last_activity_at)} · {l.country_code}</span>
            </a>
          );
        })}
      </section>

      {allowedAnywhere(c, "leads.import") && data.current ? <ImportForm pipelineKey={data.current.key} pipelineName={data.current.name} /> : null}
    </div>
  );
}
