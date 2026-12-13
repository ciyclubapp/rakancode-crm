"use client";
import { useActionState } from "react";
import { openBrandAction, changePackageAction, changeStatusAction, type PlatformResult } from "../../actions";

const input = { minHeight: 44, padding: "0 12px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", color: "var(--text)" };

function Message({ s }: { s: PlatformResult | null }) {
  if (!s?.message) return null;
  return <p className={s.ok ? "" : "error"} role={s.ok ? "status" : "alert"} style={{ margin: 0 }}>{s.message}</p>;
}

export function PackageForm({ brandId, current, packages }: { brandId: string; current: string; packages: { id: string; name: string; summary: string }[] }) {
  const [s, action, pending] = useActionState<PlatformResult | null, FormData>(changePackageAction.bind(null, brandId), null);
  return (
    <form action={action} className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 16 }}>Package</h2>
      {packages.map((p) => (
        <label key={p.id} style={{ display: "flex", gap: 8, alignItems: "flex-start", minHeight: 32 }}>
          <input type="radio" name="package" value={p.id} defaultChecked={p.id === current} style={{ marginTop: 3 }} />
          <span><b>{p.name}</b>{p.id === current ? <span className="muted"> · current</span> : null}<span className="muted" style={{ display: "block", fontSize: 13 }}>{p.summary}</span></span>
        </label>
      ))}
      <input name="reason" placeholder="Reason (e.g. paid for Global, trial ended)" aria-label="Reason" required style={input} />
      <Message s={s} />
      <button className="btn primary" type="submit" disabled={pending}>{pending ? "Saving…" : "Change package"}</button>
    </form>
  );
}

export function StatusForm({ brandId, current }: { brandId: string; current: string }) {
  const [s, action, pending] = useActionState<PlatformResult | null, FormData>(changeStatusAction.bind(null, brandId), null);
  const opts: [string, string, string][] = [
    ["active", "Active", "Normal use."],
    ["read_only", "Read-only", "People can sign in and look; changes are paused. New leads still arrive."],
    ["closed", "Closed", "Nobody can sign in to it, and its form links stop taking leads. Data is kept."],
  ];
  return (
    <form action={action} className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 16 }}>Status</h2>
      {opts.map(([v, l, d]) => (
        <label key={v} style={{ display: "flex", gap: 8, alignItems: "flex-start", minHeight: 32 }}>
          <input type="radio" name="status" value={v} defaultChecked={v === current} style={{ marginTop: 3 }} />
          <span><b>{l}</b>{v === current ? <span className="muted"> · current</span> : null}<span className="muted" style={{ display: "block", fontSize: 13 }}>{d}</span></span>
        </label>
      ))}
      <input name="reason" placeholder="Reason" aria-label="Reason" required style={input} />
      <Message s={s} />
      <button className="btn primary" type="submit" disabled={pending}>{pending ? "Saving…" : "Change status"}</button>
    </form>
  );
}

export function SupportVisit({ brandId, brandName }: { brandId: string; brandName: string }) {
  const [s, action, pending] = useActionState<PlatformResult | null, FormData>(openBrandAction.bind(null, brandId), null);
  const d = s?.detail;
  return (
    <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 16 }}>Support visit (read-only)</h2>
      {!d ? (
        <form action={action} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>See {brandName}'s people, pipelines and usage. Your reason is kept in your private visit log; the brand never sees it.</p>
          <input name="reason" placeholder="Why are you opening this brand?" aria-label="Reason" required style={input} />
          <Message s={s} />
          <button className="btn" type="submit" disabled={pending}>{pending ? "Opening…" : "Open"}</button>
        </form>
      ) : (
        <>
          <p className="muted" style={{ margin: 0 }}>Usage: {d.usage.users} people · {d.usage.pipelines} pipelines · {d.usage.countries} countries · {d.usage.branches} branches · {d.usage.leads_this_month} leads this month</p>
          <h3 style={{ margin: "6px 0 0", fontSize: 14 }}>People</h3>
          <ul style={{ margin: 0, paddingLeft: 18 }}>{d.people.map((p) => <li key={p.email}>{p.name ?? p.email} <span className="muted">· {p.email} · {p.is_owner ? "Owner" : p.roles.join(", ")}</span></li>)}</ul>
          <h3 style={{ margin: "6px 0 0", fontSize: 14 }}>Pipelines</h3>
          <ul style={{ margin: 0, paddingLeft: 18 }}>{d.pipelines.map((p) => <li key={p.key}>{p.name} <span className="muted">· {p.leads} leads</span></li>)}</ul>
        </>
      )}
    </section>
  );
}
