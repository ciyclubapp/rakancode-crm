"use client";
// Settings → Mika → First contact (decision 0013): per pipeline, Mika writes to new form leads on WhatsApp
// within a minute, sends two reminders if they don't answer, then marks the lead KIV.
import { useState, useTransition } from "react";
import type { FirstContactPipeline } from "@rakancode/core";
import { setFirstContactAction } from "../mika/actions";

function Row({ p, canEdit }: { p: FirstContactPipeline; canEdit: boolean }) {
  const [on, setOn] = useState(p.first_contact);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", padding: "10px 0", borderTop: "1px solid var(--line)" }}>
      <label style={{ display: "flex", gap: 10, alignItems: "center", flex: "1 1 240px", cursor: canEdit ? "pointer" : "default" }}>
        <input type="checkbox" checked={on} disabled={!canEdit || pending} aria-label={`First contact for ${p.name}`}
          onChange={(e) => {
            const next = e.target.checked; setOn(next); setMsg(null);
            start(async () => { const r = await setFirstContactAction(p.key, next); setMsg(r.ok ? "Saved" : r.message ?? "Couldn't save."); if (!r.ok) setOn(!next); });
          }} />
        <span>
          <strong>{p.name}</strong>
          <span className="muted" style={{ display: "block", fontSize: 13 }}>
            {p.number ? `Sends from ${p.number}` : "No connected WhatsApp number (linked by QR) for this pipeline yet, so nothing can be sent."}
          </span>
        </span>
      </label>
      {msg ? <span className={msg === "Saved" ? "ok" : "error"} role="status" style={{ fontSize: 13 }}>{msg}</span> : null}
    </div>
  );
}

export function FirstContact({ pipelines, canEdit }: { pipelines: FirstContactPipeline[]; canEdit: boolean }) {
  return (
    <div className="field" style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--line)" }}>
      <strong>First contact with new form leads</strong>
      <span className="muted" style={{ fontSize: 13 }}>
        When a lead fills in a website form or a Facebook Instant Form, Mika writes to them on WhatsApp within a minute, day or night,
        using the instructions above and the lead's answers. No reply: a short reminder after 1 day and after 3 days, then the lead is marked KIV
        after 5 days. It stops as soon as the lead replies or someone from the team writes. Mika never mentions prices or grants.
      </span>
      <div>{pipelines.map((p) => <Row key={p.id} p={p} canEdit={canEdit} />)}</div>
    </div>
  );
}
