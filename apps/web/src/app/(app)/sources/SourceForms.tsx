"use client";
// Secret links are shown once, here, right after they are made. Only a hash is kept.
import { useActionState, useState, useTransition } from "react";
import { addSourceAction, newLinkAction, updateSourceAction, type LinkResult } from "./actions";

function ShowOnce({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: 12, borderRadius: 8, background: "var(--hero)" }}>
      <b>Copy this link now. It won't be shown again.</b>
      <code style={{ overflowWrap: "anywhere", fontSize: 13 }}>{url}</code>
      <button type="button" className="btn" onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); }}>{copied ? "Copied" : "Copy link"}</button>
      <span className="muted" style={{ fontSize: 13 }}>Paste it where the form sends its answers (Wix: Automations → Send HTTP request, POST, JSON). Anyone with the link can send leads, so keep it out of public pages and chats.</span>
    </div>
  );
}

export function AddSourceForm({ pipelines }: { pipelines: { key: string; name: string }[] }) {
  const [state, action, pending] = useActionState<LinkResult | null, FormData>(addSourceAction, null);
  return (
    <form action={action} className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 16 }}>Add a website form</h2>
      <label className="field">Name<input name="name" placeholder="e.g. business.ciyclub.com.my licensing form" required /></label>
      <label className="field">Leads go to<select name="pipeline">{pipelines.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</select></label>
      <label className="field">Website (for your reference)<input name="site" placeholder="e.g. business.ciyclub.com.my" /></label>
      <button className="btn primary" type="submit" disabled={pending}>{pending ? "Adding…" : "Add and make a link"}</button>
      {state?.message ? <p className="error" role="alert" style={{ margin: 0 }}>{state.message}</p> : null}
      {state?.url ? <ShowOnce url={state.url} /> : null}
    </form>
  );
}

export function NewLinkButton({ sourceId, hasLink }: { sourceId: string; hasLink: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  if (url) return <ShowOnce url={url} />;
  const make = () => start(async () => { const r = await newLinkAction(sourceId); if (r.url) setUrl(r.url); });
  if (hasLink && confirming) {
    return (
      <span style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <span className="muted" style={{ fontSize: 13 }}>The old link stops working at once.</span>
        <button type="button" className="btn primary" disabled={pending} onClick={make}>{pending ? "Making…" : "Replace it"}</button>
        <button type="button" className="btn" onClick={() => setConfirming(false)}>Keep it</button>
      </span>
    );
  }
  return (
    <button type="button" className="btn" disabled={pending} onClick={() => (hasLink ? setConfirming(true) : make())}>
      {pending ? "Making…" : hasLink ? "Replace link" : "Make link"}
    </button>
  );
}

/** Edit a source's name, note and (website forms only) pipeline, in place. */
export function EditSource({ id, name, site, kind, pipelineKey, pipelines }: {
  id: string; name: string; site: string | null; kind: string; pipelineKey: string; pipelines: { key: string; name: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [n, setN] = useState(name);
  const [s, setS] = useState(site ?? "");
  const [p, setP] = useState(pipelineKey);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <button type="button" className="btn" onClick={() => setOpen(true)}>Edit</button>;
  const save = () => start(async () => {
    const r = await updateSourceAction(id, { name: n, site: s, pipeline: kind === "form" ? p : undefined });
    if (r.ok) { setOpen(false); setErr(null); } else setErr(r.message ?? "Could not save.");
  });
  return (
    <div style={{ flexBasis: "100%", display: "flex", flexDirection: "column", gap: 8, paddingTop: 8 }}>
      <label className="field">Name<input value={n} onChange={(e) => setN(e.target.value)} maxLength={120} /></label>
      <label className="field">Info / website (for your reference)<input value={s} onChange={(e) => setS(e.target.value)} maxLength={200} /></label>
      {kind === "form" ? <label className="field">Leads go to<select value={p} onChange={(e) => setP(e.target.value)}>{pipelines.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</select></label>
        : kind === "meta_lead_ads" ? <span className="muted" style={{ fontSize: 13 }}>The pipeline for an Instant Form is chosen under Facebook and Instagram Instant Forms.</span> : null}
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="btn primary" disabled={pending || !n.trim()} onClick={save}>{pending ? "Saving…" : "Save"}</button>
        <button type="button" className="btn" onClick={() => { setOpen(false); setN(name); setS(site ?? ""); setP(pipelineKey); setErr(null); }}>Cancel</button>
      </div>
      {err ? <p className="error" role="alert" style={{ margin: 0 }}>{err}</p> : null}
    </div>
  );
}
