"use client";
// Meta Instant Forms (decision 0012): connect the brand's Facebook Pages once, then give each form a
// pipeline. New submissions then arrive in the CRM within seconds.
import { useEffect, useState, useTransition } from "react";
import type { MetaFormRow } from "@rakancode/core";
import { connectPagesAction, listFormsAction, setFormPipelineAction, fetchRecentAction, disconnectPageAction } from "./instantFormActions";

type FbLogin = { login(cb: (r: { authResponse?: { code?: string } | null }) => void, o: Record<string, unknown>): void; init(o: Record<string, unknown>): void };
const fb = () => (window as unknown as { FB?: FbLogin }).FB;

const input = { minHeight: 40, padding: "0 10px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", color: "var(--text)", maxWidth: "100%" };
type Msg = { ok: boolean; text: string } | null;
const Note = ({ m }: { m: Msg }) => (m ? <p className={m.ok ? "ok" : "error"} role={m.ok ? "status" : "alert"} style={{ margin: 0, fontSize: 14 }}>{m.text}</p> : null);

export interface PageView { id: string; page_id: string; name: string; status: string; last_error: string | null; last_lead_at: string | null }

function ConnectButton({ appId, configId, graphVersion, again }: { appId: string; configId: string; graphVersion: string; again: boolean }) {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  useEffect(() => {
    if (fb()) { setReady(true); return; }
    const w = window as unknown as { fbAsyncInit?: () => void };
    const prev = w.fbAsyncInit;
    w.fbAsyncInit = () => { prev?.(); fb()!.init({ appId, autoLogAppEvents: true, xfbml: false, version: graphVersion }); setReady(true); };
    if (!document.getElementById("facebook-jssdk")) {
      const s = document.createElement("script");
      s.id = "facebook-jssdk"; s.async = true; s.defer = true; s.crossOrigin = "anonymous";
      s.src = "https://connect.facebook.net/en_US/sdk.js";
      document.body.appendChild(s);
    }
  }, [appId, graphVersion]);
  function start() {
    const F = fb();
    if (!F || busy) return;
    setMsg(null); setBusy(true);
    F.login(async (r) => {
      if (!r.authResponse?.code) { setBusy(false); setMsg({ ok: false, text: "Facebook sign-in was closed before the end. Nothing was changed." }); return; }
      const res = await connectPagesAction(r.authResponse.code);
      setBusy(false); setMsg({ ok: res.ok, text: res.message ?? "" });
    }, { config_id: configId, response_type: "code", override_default_response_type: true });
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-start" }}>
      <button className="btn primary" type="button" onClick={start} disabled={!ready || busy}>
        {busy ? "Connecting…" : !ready ? "Loading…" : again ? "Connect more Pages, or reconnect" : "Connect Facebook Pages"}
      </button>
      <Note m={msg} />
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

function PageCard({ p, pipelines }: { p: PageView; pipelines: { key: string; name: string }[] }) {
  const [forms, setForms] = useState<MetaFormRow[] | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();
  const load = () => start(async () => { const r = await listFormsAction(p.id); if (r.ok) setForms(r.data ?? []); else setMsg({ ok: false, text: r.message }); });
  return (
    <div style={{ padding: "12px 16px", borderTop: "1px solid var(--line)", display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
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

export function InstantForms({ settings, pages, pipelines, problems }: {
  settings: { appId: string; configId: string; graphVersion: string } | null; pages: PageView[];
  pipelines: { key: string; name: string }[]; problems: { unmapped: number; failed: number; retrying: number };
}) {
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
        {settings ? <ConnectButton {...settings} again={pages.length > 0} />
          : <p className="muted" style={{ margin: 0, fontSize: 14 }}>Not switched on for this server yet.</p>}
      </div>
      {pages.map((p) => <PageCard key={p.id} p={p} pipelines={pipelines} />)}
    </section>
  );
}
