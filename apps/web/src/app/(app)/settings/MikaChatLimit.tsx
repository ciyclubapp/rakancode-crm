"use client";
// Settings → Mika: how many autopilot replies Mika may send in one chat in 24 hours. "No limit" is allowed;
// the loop guard (20 replies in one hour) stays whatever is chosen.
import { useState, useTransition } from "react";
import { setChatLimitAction } from "../mika/actions";

const CHOICES: (number | null)[] = [8, 20, 50, 100, null];

export function MikaChatLimit({ limit, canEdit }: { limit: number | null; canEdit: boolean }) {
  const [v, setV] = useState<number | null>(limit);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const choices = CHOICES.includes(limit) ? CHOICES : [limit, ...CHOICES];
  return (
    <div className="field" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <label htmlFor="mika-chat-limit"><strong>Autopilot replies per chat, per day</strong></label>
      <select id="mika-chat-limit" value={v === null ? "none" : String(v)} disabled={!canEdit || pending} style={{ maxWidth: 260 }}
        onChange={(e) => {
          const next = e.target.value === "none" ? null : Number(e.target.value);
          const before = v; setV(next); setMsg(null);
          start(async () => { const r = await setChatLimitAction(next); setMsg(r.ok ? "Saved" : r.message ?? "Couldn't save."); if (!r.ok) setV(before); });
        }}>
        {choices.map((x) => <option key={String(x)} value={x === null ? "none" : String(x)}>{x === null ? "No limit" : `${x} replies`}</option>)}
      </select>
      <span className="muted" style={{ fontSize: 13 }}>
        When Mika reaches this in one chat, she hands it to the team. Choosing "Attend this chat" in the Inbox starts the count again.
        Whatever you choose, Mika stops after 20 replies in one hour, so she can't get stuck answering another bot's automatic replies.
      </span>
      {msg ? <span className={msg === "Saved" ? "ok" : "error"} role="status">{msg}</span> : null}
    </div>
  );
}
