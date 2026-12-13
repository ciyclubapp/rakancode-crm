"use client";
// Writing back: free text while the 24-hour window is open, an approved template any time.
import { useState, useTransition } from "react";
import type { MetaTemplate } from "@rakancode/core";
import { sendTextAction, sendTemplateAction } from "../actions";

const field = { minHeight: 44, padding: "8px 12px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", color: "var(--text)", font: "inherit" } as const;

function fill(body: string, params: string[]) {
  return body.replace(/\{\{\s*(\d+)\s*\}\}/g, (_, n) => params[Number(n) - 1] || `{{${n}}}`);
}

export function Composer({ conversationId, windowOpen, templates, templateError, serverReady }:
  { conversationId: string; windowOpen: boolean; templates: MetaTemplate[]; templateError: string | null; serverReady: boolean }) {
  const [mode, setMode] = useState<"text" | "template">(windowOpen ? "text" : "template");
  const [text, setText] = useState("");
  const [pick, setPick] = useState(0);
  const [params, setParams] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const t = templates[pick];

  if (!serverReady) return <p className="muted" style={{ margin: 0 }}>WhatsApp isn't set up on this server yet.</p>;

  const sendText = () => start(async () => {
    setMsg(null);
    const r = await sendTextAction(conversationId, text);
    if (r.ok) setText(""); else setMsg(r.message ?? "Not sent");
  });
  const sendTemplate = () => start(async () => {
    if (!t) return;
    setMsg(null);
    const p = Array.from({ length: t.params }, (_, i) => params[i] ?? "");
    const r = await sendTemplateAction(conversationId, { name: t.name, language: t.language, params: p, preview: fill(t.body, p) });
    if (r.ok) setParams([]); else setMsg(r.message ?? "Not sent");
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid var(--line)", paddingTop: 10 }}>
      <div role="tablist" style={{ display: "flex", gap: 6 }}>
        <button type="button" role="tab" aria-selected={mode === "text"} className={`btn${mode === "text" ? " primary" : ""}`} onClick={() => setMode("text")} disabled={!windowOpen}>Message</button>
        <button type="button" role="tab" aria-selected={mode === "template"} className={`btn${mode === "template" ? " primary" : ""}`} onClick={() => setMode("template")}>Template</button>
      </div>
      {!windowOpen ? <p className="muted" style={{ margin: 0, fontSize: 14 }}>More than 24 hours since their last message, so WhatsApp only allows an approved template until they reply.</p> : null}
      {mode === "text" ? (
        <form onSubmit={(e) => { e.preventDefault(); sendText(); }} style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={4096} placeholder="Write a message" aria-label="Message"
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (text.trim()) sendText(); } }}
            style={{ ...field, flex: 1, minWidth: 0, resize: "vertical" }} />
          <button className="btn primary" type="submit" disabled={pending || !text.trim()}>{pending ? "Sending…" : "Send"}</button>
        </form>
      ) : templates.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>{templateError ? `Templates couldn't be loaded: ${templateError}` : "No approved templates yet. Create them in WhatsApp Manager."}</p>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); sendTemplate(); }} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <select aria-label="Template" value={pick} onChange={(e) => { setPick(Number(e.target.value)); setParams([]); }} style={field}>
            {templates.map((x, i) => <option key={`${x.name}-${x.language}`} value={i}>{x.name} ({x.language})</option>)}
          </select>
          {t ? Array.from({ length: t.params }, (_, i) => (
            <input key={i} aria-label={`Field ${i + 1}`} placeholder={`{{${i + 1}}}`} value={params[i] ?? ""} required
              onChange={(e) => { const n = [...params]; n[i] = e.target.value; setParams(n); }} style={field} />
          )) : null}
          {t ? <div className="muted" style={{ fontSize: 14, whiteSpace: "pre-wrap", padding: 8, border: "1px dashed var(--line)", borderRadius: 8 }}>{fill(t.body, params)}</div> : null}
          <button className="btn primary" type="submit" disabled={pending} style={{ alignSelf: "flex-start" }}>{pending ? "Sending…" : "Send template"}</button>
        </form>
      )}
      {msg ? <p className="error" role="alert" style={{ margin: 0 }}>{msg}</p> : null}
    </div>
  );
}
