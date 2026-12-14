"use client";
// Settings → Hand-offs: the branch clock and how people are alerted (in the CRM always).
import { useState, useTransition } from "react";
import { saveHandoffSettingsAction } from "../handoffs/actions";

const MINUTES = [5, 10, 15, 20, 30, 45, 60, 120, 240, 480, 1440];
const label = (m: number) => (m < 60 ? `${m} minutes` : m === 1440 ? "24 hours" : `${m / 60} hour${m === 60 ? "" : "s"}`);

export function HandoffSettings({ minutes, email, whatsapp, canEdit, hasQrNumber }: { minutes: number; email: boolean; whatsapp: boolean; canEdit: boolean; hasQrNumber: boolean }) {
  const [v, setV] = useState({ minutes, email, whatsapp });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const save = (next: typeof v) => {
    const before = v; setV(next); setMsg(null);
    start(async () => {
      const r = await saveHandoffSettingsAction(next.minutes, next.email, next.whatsapp);
      setMsg({ ok: r.ok, text: r.ok ? "Saved" : r.message ?? "Couldn't save." });
      if (!r.ok) setV(before);
    });
  };
  const options = MINUTES.includes(v.minutes) ? MINUTES : [...MINUTES, v.minutes].sort((a, b) => a - b);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <label className="field" style={{ maxWidth: 320 }}>A branch has this long to take a lead
        <select value={v.minutes} disabled={!canEdit || pending} onChange={(e) => save({ ...v, minutes: Number(e.target.value) })}>
          {options.map((m) => <option key={m} value={m}>{label(m)}</option>)}
        </select>
      </label>
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>If nobody at the branch takes it or replies in time, the lead moves to the next nearest branch, then back to the person who passed it.</p>
      <fieldset style={{ border: 0, padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 6 }}>
        <legend style={{ fontWeight: 600, marginBottom: 4 }}>Alert people about hand-offs by</legend>
        <label><input type="checkbox" checked disabled /> The Hand-offs list in the CRM (always)</label>
        <label><input type="checkbox" checked={v.email} disabled={!canEdit || pending} onChange={(e) => save({ ...v, email: e.target.checked })} /> Email</label>
        <label><input type="checkbox" checked={v.whatsapp} disabled={!canEdit || pending} onChange={(e) => save({ ...v, whatsapp: e.target.checked })} /> WhatsApp to their mobile, from your number linked by QR</label>
        {v.whatsapp && !hasQrNumber ? <span className="muted" style={{ fontSize: 13 }}>No number linked by QR is connected, so WhatsApp alerts can't go out yet.</span> : null}
      </fieldset>
      {msg ? <span className={msg.ok ? "ok" : "error"} role="status">{msg.text}</span> : null}
    </div>
  );
}
