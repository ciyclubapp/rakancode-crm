"use client";
// Writing back: free text while the 24-hour window is open, an approved template any time.
// The box grows as you type; Enter sends, Shift+Enter starts a new line.
import { useRef, useState, useTransition } from "react";
import type { MetaTemplate } from "@rakancode/core";
import { sendTextAction, sendTemplateAction } from "../actions";
import { draftReplyAction } from "../../mika/actions";

const field = { minHeight: "2.6rem", padding: "0 0.8rem", border: "1px solid var(--line)", borderRadius: "0.6rem", background: "var(--panel)", color: "var(--text)", font: "inherit", fontSize: "0.93rem" } as const;

function fill(body: string, params: string[]) {
  return body.replace(/\{\{\s*(\d+)\s*\}\}/g, (_, n) => params[Number(n) - 1] || `{{${n}}}`);
}

const SendIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12l16-8-6 16-3-7z" /></svg>
);

const SparkIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" /></svg>
);

/** mika: show "Draft with Mika" (the package has Mika replies); mikaReady: the AI key is on this server. */
/** linked: a number linked by QR (no templates, no 24-hour window). */
export function Composer({ conversationId, windowOpen, templates, templateError, serverReady, mika = false, mikaReady = false, linked = false }:
  { conversationId: string; windowOpen: boolean; templates: MetaTemplate[]; templateError: string | null; serverReady: boolean; mika?: boolean; mikaReady?: boolean; linked?: boolean }) {
  const [mode, setMode] = useState<"text" | "template">(windowOpen ? "text" : "template");
  const [text, setText] = useState("");
  const [pick, setPick] = useState(0);
  const [params, setParams] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [drafting, startDraft] = useTransition();
  // The last text Mika suggested: sent unchanged it is recorded "as_is", otherwise "edited".
  const [draft, setDraft] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const t = templates[pick];

  if (!serverReady) return <div className="ibx-compose"><p className="ibx-note">WhatsApp isn't set up on this server yet.</p></div>;

  const grow = () => { const el = box.current; if (el) { el.style.height = "auto"; el.style.height = `${el.scrollHeight}px`; } };
  const sendText = () => start(async () => {
    if (!text.trim()) return;
    setMsg(null);
    const used = draft === null ? null : text.trim() === draft.trim() ? "as_is" : "edited";
    const r = await sendTextAction(conversationId, text, used);
    if (r.ok) { setText(""); setDraft(null); requestAnimationFrame(() => { if (box.current) box.current.style.height = "auto"; }); } else setMsg(r.message ?? "Not sent");
  });
  const askMika = () => startDraft(async () => {
    setMsg(null);
    const r = await draftReplyAction(conversationId);
    if (!r.ok) { setMsg(r.message); return; }
    setText(r.text); setDraft(r.text);
    requestAnimationFrame(() => { grow(); box.current?.focus(); });
  });
  const sendTemplate = () => start(async () => {
    if (!t) return;
    setMsg(null);
    const p = Array.from({ length: t.params }, (_, i) => params[i] ?? "");
    const r = await sendTemplateAction(conversationId, { name: t.name, language: t.language, params: p, preview: fill(t.body, p) });
    if (r.ok) setParams([]); else setMsg(r.message ?? "Not sent");
  });

  return (
    <div className="ibx-compose">
      {linked ? null : <div role="tablist" aria-label="Message type" style={{ display: "flex", gap: "0.4rem" }}>
        <button type="button" role="tab" className="pill" aria-selected={mode === "text"} aria-pressed={mode === "text"} onClick={() => setMode("text")} disabled={!windowOpen}>Message</button>
        <button type="button" role="tab" className="pill" aria-selected={mode === "template"} aria-pressed={mode === "template"} onClick={() => setMode("template")}>Template</button>
      </div>}
      {!windowOpen ? <p className="ibx-note">It's been more than 24 hours since their last message, so WhatsApp only allows an approved template until they reply.</p> : null}
      {mode === "text" ? (
        <>
        {mika ? (
          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
            <button type="button" className="pill mika-btn" onClick={askMika} disabled={drafting || !mikaReady}
              title={mikaReady ? "Mika writes a reply for you to check and send" : "Mika isn't switched on on this server yet"}>
              <SparkIcon /> {drafting ? "Mika is writing…" : draft !== null ? "Try another draft" : "Draft with Mika"}
            </button>
            {draft !== null ? <span className="ibx-note" style={{ margin: 0 }}>Mika's draft: check it, change anything, then send. Nothing is sent until you press Send.</span> : null}
          </div>
        ) : null}
        <form onSubmit={(e) => { e.preventDefault(); sendText(); }} className="compose-row">
          <textarea ref={box} className="compose-input" value={text} rows={1} maxLength={4096} placeholder="Write a message" aria-label="Message"
            onChange={(e) => { setText(e.target.value); grow(); }}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); sendText(); } }} />
          <button className="send-btn" type="submit" disabled={pending || !text.trim()} aria-label={pending ? "Sending" : "Send"}><SendIcon /></button>
        </form>
        </>
      ) : templates.length === 0 ? (
        <p className="ibx-note">{templateError ? `Templates couldn't be loaded: ${templateError}` : "No approved templates yet. Create them in WhatsApp Manager."}</p>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); sendTemplate(); }} style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
          <select aria-label="Template" value={pick} onChange={(e) => { setPick(Number(e.target.value)); setParams([]); }} style={field}>
            {templates.map((x, i) => <option key={`${x.name}-${x.language}`} value={i}>{x.name} ({x.language})</option>)}
          </select>
          {t ? Array.from({ length: t.params }, (_, i) => (
            <input key={i} aria-label={`Field ${i + 1}`} placeholder={`Value for {{${i + 1}}}`} value={params[i] ?? ""} required
              onChange={(e) => { const n = [...params]; n[i] = e.target.value; setParams(n); }} style={field} />
          )) : null}
          <div className="compose-row">
            {t ? <div className="bubble out" style={{ flex: 1, maxWidth: "none", alignSelf: "stretch", opacity: 0.9 }}>{fill(t.body, params)}</div> : null}
            <button className="send-btn" type="submit" disabled={pending} aria-label={pending ? "Sending" : "Send template"}><SendIcon /></button>
          </div>
        </form>
      )}
      {msg ? <p className="error" role="alert" style={{ margin: 0 }}>{msg}</p> : null}
    </div>
  );
}
