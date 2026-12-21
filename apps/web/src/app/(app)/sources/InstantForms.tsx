"use client";
// Meta Instant Forms (decision 0012): connect the brand's Facebook Pages once, then give each form a
// pipeline. New submissions then arrive in the CRM within seconds.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { MetaFormRow, StagedPage } from "@rakancode/core";
import { listFormsAction, setFormPipelineAction, fetchRecentAction, disconnectPageAction, connectSelectedPagesAction, disconnectPagesAction } from "./instantFormActions";


const input = { minHeight: 40, padding: "0 10px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", color: "var(--text)", maxWidth: "100%" };
type Msg = { ok: boolean; text: string } | null;
const Note = ({ m }: { m: Msg }) => (m ? <p className={m.ok ? "ok" : "error"} role={m.ok ? "status" : "alert"} style={{ margin: 0, fontSize: 14 }}>{m.text}</p> : null);

export interface PageView { id: string; page_id: string; name: string; status: string; last_error: string | null; last_lead_at: string | null }

function ConnectButton({ again, result }: { again: boolean; result: Msg }) {
  const [busy, setBusy] = useState(false);
  // A full-page trip to Facebook and back (/api/meta/connect): no pop-up for a browser to block.
  function start() { setBusy(true); window.location.href = "/api/meta/connect"; }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-start" }}>
      <button className="btn primary" type="button" onClick={start} disabled={busy}>
        {busy ? "Opening Facebook…" : again ? "Connect more Pages, or reconnect" : "Connect Facebook Pages"}
      </button>
      <Note m={result} />
    </div>
  );
}

function FormRow({ pageId, f, pipelines }: { pageId: string; f: MetaFormRow; pipelines: { key: string; name: string }[] }) {
  const [pipeline, setPipeline] = useState(f.pipelineKey ?? "");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", padding: "10px 0", borderTop: "1px solid var(--line)" }}>
      <div style={{ flex: "1 1 220px" }}>
        <div style={{ fontWeight: 600 }}>{f.name}</div>
        <div className="muted" style={{ fontSize: 13 }}>
          {f.status === "ACTIVE" ? "Active" : f.status.toLowerCase()}{f.leadsCount !== null ? ` · ${f.leadsCount} leads on Facebook` : ""}
          {f.waiting ? <b style={{ color: "var(--warn, #b45309)" }}> · {f.waiting} waiting for a pipeline</b> : null}
        </div>
      </div>
      <select aria-label={`Leads from ${f.name} go to`} value={pipeline} disabled={pending} style={input}
        onChange={(e) => {
          const v = e.target.value; setPipeline(v); setMsg(null);
          start(async () => { const r = await setFormPipelineAction({ pageId, formId: f.formId, formName: f.name, pipeline: v }); setMsg({ ok: r.ok, text: r.message ?? "" }); if (!r.ok) setPipeline(f.pipelineKey ?? ""); });
        }}>
        <option value="">Not taken in</option>
        {pipelines.map((p) => <option key={p.key} value={p.key}>Leads go to {p.name}</option>)}
      </select>
      {pipeline ? (
        <button type="button" className="btn" disabled={pending} title="Bring in this form's leads from the last 30 days (leads already here are skipped)"
          onClick={() => start(async () => { setMsg({ ok: true, text: "Bringing in the last 30 days…" }); const r = await fetchRecentAction(f.formId, 30); setMsg({ ok: r.ok, text: r.message ?? "" }); })}>
          Bring in last 30 days
        </button>
      ) : null}
      <div style={{ flexBasis: "100%" }}><Note m={msg} /></div>
    </div>
  );
}

function PageCard({ p, pipelines, ticked, onTick }: { p: PageView; pipelines: { key: string; name: string }[]; ticked: boolean; onTick: (on: boolean) => void }) {
  const [forms, setForms] = useState<MetaFormRow[] | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();
  const load = () => start(async () => { const r = await listFormsAction(p.id); if (r.ok) setForms(r.data ?? []); else setMsg({ ok: false, text: r.message }); });
  return (
    <div style={{ padding: "12px 16px", borderTop: "1px solid var(--line)", display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <input type="checkbox" checked={ticked} onChange={(e) => onTick(e.target.checked)} aria-label={`Select ${p.name || p.page_id}`} style={{ width: 20, height: 20 }} />
        <div style={{ flex: "1 1 220px" }}>
          <div style={{ fontWeight: 600 }}>{p.name || p.page_id}</div>
          <div className="muted" style={{ fontSize: 13 }}>
            {p.status === "connected" ? "Connected" : <b className="error">Needs connecting again{p.last_error ? `: ${p.last_error}` : ""}</b>}
            {p.last_lead_at ? ` · last lead ${new Date(p.last_lead_at).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur", dateStyle: "medium", timeStyle: "short" })}` : " · no leads yet"}
          </div>
        </div>
        <button type="button" className="btn" onClick={load} disabled={pending}>{pending && !forms ? "Loading…" : forms ? "Refresh forms" : "Show forms"}</button>
        {confirm ? (
          <>
            <button type="button" className="btn" disabled={pending} onClick={() => start(async () => { const r = await disconnectPageAction(p.id); setMsg({ ok: r.ok, text: r.message ?? "" }); setConfirm(false); })}>Yes, disconnect</button>
            <button type="button" className="btn" onClick={() => setConfirm(false)}>Keep</button>
          </>
        ) : <button type="button" className="btn" onClick={() => setConfirm(true)}>Disconnect</button>}
      </div>
      {confirm ? <p className="muted" style={{ margin: 0, fontSize: 13 }}>Leads from this Page's forms stop coming in. Leads already here stay.</p> : null}
      <Note m={msg} />
      {forms ? (forms.length === 0 ? <p className="muted" style={{ margin: 0 }}>This Page has no Instant Forms.</p>
        : <div>{forms.map((f) => <FormRow key={f.formId} pageId={p.page_id} f={f} pipelines={pipelines} />)}</div>) : null}
    </div>
  );
}

const STATE_TEXT: Record<StagedPage["state"], string> = { new: "", connected: "Connected: tick to refresh", elsewhere: "In another workspace", no_access: "No advertiser access" };

/** The Pages Facebook shared: tick the ones to connect. Nothing is connected until "Connect selected". */
function Picker({ pick }: { pick: { id: string; pages: StagedPage[] } }) {
  const usable = pick.pages.filter((p) => p.state === "new" || p.state === "connected");
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const [done, setDone] = useState(false);
  const router = useRouter();
  const shown = pick.pages.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));
  const shownUsable = shown.filter((p) => p.state === "new" || p.state === "connected");
  const toggle = (id: string, on: boolean) => setTicked((t) => { const n = new Set(t); on ? n.add(id) : n.delete(id); return n; });
  if (done) return <div style={{ padding: "12px 16px", borderTop: "1px solid var(--line)" }}><Note m={msg} /></div>;
  return (
    <div style={{ padding: "12px 16px", borderTop: "1px solid var(--line)", display: "flex", flexDirection: "column", gap: 8 }} data-testid="picker">
      <div style={{ fontWeight: 600 }}>Facebook shared {pick.pages.length} Page{pick.pages.length === 1 ? "" : "s"}. Tick the ones to connect.</div>
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>Nothing is connected yet. Only the Pages you tick will send leads here.</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <input type="search" placeholder="Search Pages" value={q} onChange={(e) => setQ(e.target.value)} style={{ ...input, flex: "1 1 200px" }} aria-label="Search Pages" />
        <button type="button" className="btn" onClick={() => setTicked(new Set([...ticked, ...shownUsable.map((p) => p.pageId)]))}>Select all{q ? " shown" : ""}</button>
        <button type="button" className="btn" onClick={() => setTicked(new Set())}>Select none</button>
      </div>
      <div style={{ maxHeight: 360, overflowY: "auto", border: "1px solid var(--line)", borderRadius: 8 }}>
        {shown.map((p) => (
          <label key={p.pageId} style={{ display: "flex", gap: 10, alignItems: "center", padding: "8px 12px", borderTop: "1px solid var(--line)", opacity: p.state === "new" || p.state === "connected" ? 1 : 0.6 }}>
            <input type="checkbox" disabled={p.state !== "new" && p.state !== "connected"} checked={ticked.has(p.pageId)} onChange={(e) => toggle(p.pageId, e.target.checked)} style={{ width: 20, height: 20 }} />
            <span style={{ flex: 1 }}>{p.name || p.pageId}</span>
            <span className="muted" style={{ fontSize: 12 }}>{STATE_TEXT[p.state]}</span>
          </label>
        ))}
        {shown.length === 0 ? <p className="muted" style={{ margin: 0, padding: 12 }}>No Page matches.</p> : null}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <button type="button" className="btn primary" disabled={pending || ticked.size === 0}
          onClick={() => start(async () => { const r = await connectSelectedPagesAction(pick.id, [...ticked]); setMsg({ ok: r.ok, text: r.message ?? "" }); if (r.ok) { setDone(true); router.replace("/sources"); } })}>
          {pending ? "Connecting…" : `Connect selected (${ticked.size})`}
        </button>
        <span className="muted" style={{ fontSize: 13 }}>{usable.length} can be connected</span>
      </div>
      <Note m={msg} />
    </div>
  );
}

export function InstantForms({ settings, result, pick, pages, pipelines, problems }: {
  settings: { appId: string; configId: string; graphVersion: string } | null; result: Msg; pick: { id: string; pages: StagedPage[] } | null; pages: PageView[];
  pipelines: { key: string; name: string }[]; problems: { unmapped: number; failed: number; retrying: number };
}) {
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [bulkMsg, setBulkMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const tick = (id: string, on: boolean) => setTicked((t) => { const n = new Set(t); on ? n.add(id) : n.delete(id); return n; });
  const mine = new Set(pages.map((p) => p.id));
  const chosen = [...ticked].filter((id) => mine.has(id));
  return (
    <section className="card" style={{ padding: 0 }}>
      <div style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>Facebook and Instagram Instant Forms</h2>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          Connect the Facebook Pages your lead ads run on, then choose a pipeline for each form. New submissions arrive here within seconds.
          You need to be an admin (or advertiser) of the Page.
        </p>
        {problems.unmapped ? <p className="error" style={{ margin: 0, fontSize: 14 }}>{problems.unmapped} lead{problems.unmapped === 1 ? " is" : "s are"} waiting: choose a pipeline for their form below.</p> : null}
        {problems.retrying ? <p className="muted" style={{ margin: 0, fontSize: 14 }}>{problems.retrying} lead{problems.retrying === 1 ? "" : "s"} couldn't be fetched from Facebook yet and will be tried again.</p> : null}
        {problems.failed ? <p className="error" style={{ margin: 0, fontSize: 14 }}>{problems.failed} lead{problems.failed === 1 ? "" : "s"} in the last 7 days couldn't be taken in (for example, no phone or email). Check Leads Center on Facebook.</p> : null}
        {settings ? <ConnectButton again={pages.length > 0} result={result} />
          : <p className="muted" style={{ margin: 0, fontSize: 14 }}>Not switched on for this server yet.</p>}
      </div>
      {pick ? <Picker pick={pick} /> : null}
      {pages.length > 1 ? (
        <div style={{ padding: "10px 16px", borderTop: "1px solid var(--line)", display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <span style={{ fontWeight: 600 }}>{pages.length} connected Pages</span>
          <button type="button" className="btn" onClick={() => setTicked(new Set(pages.map((p) => p.id)))}>Select all</button>
          <button type="button" className="btn" onClick={() => { setTicked(new Set()); setConfirm(false); }}>Select none</button>
          {confirm ? (
            <>
              <button type="button" className="btn" disabled={pending}
                onClick={() => start(async () => { const r = await disconnectPagesAction(chosen); setBulkMsg({ ok: r.ok, text: r.message ?? "" }); setConfirm(false); setTicked(new Set()); })}>
                {pending ? "Disconnecting…" : `Yes, disconnect ${chosen.length}`}
              </button>
              <button type="button" className="btn" onClick={() => setConfirm(false)}>Keep</button>
            </>
          ) : <button type="button" className="btn" disabled={chosen.length === 0} onClick={() => setConfirm(true)}>Disconnect selected ({chosen.length})</button>}
          {confirm ? <span className="muted" style={{ fontSize: 13, flexBasis: "100%" }}>Leads from these Pages' forms stop coming in. Leads already here stay.</span> : null}
          <div style={{ flexBasis: "100%" }}><Note m={bulkMsg} /></div>
        </div>
      ) : null}
      {pages.map((p) => <PageCard key={p.id} p={p} pipelines={pipelines} ticked={ticked.has(p.id)} onTick={(on) => tick(p.id, on)} />)}
    </section>
  );
}
