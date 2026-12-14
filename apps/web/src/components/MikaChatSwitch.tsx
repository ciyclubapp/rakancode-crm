"use client";
// Mika for one chat (the lead panel beside the chat; on phones, behind the lead's ⓘ button): follow the
// number's autopilot switch, make Mika attend this chat (straight away or after X hours once the team has
// written), or stop Mika for this lead.
import { useState, useTransition } from "react";
import { setChatMikaAction } from "@/app/(app)/mika/actions";

const HOURS = [0, 1, 2, 3, 6, 12, 24, 48, 72];

export function MikaChatSwitch({ conversationId, mode, resumeHours, numberOn, handoff, canChange }: {
  conversationId: string; mode: "on" | "off" | null; resumeHours: number; numberOn: boolean; handoff: string | null; canChange: boolean;
}) {
  const [m, setM] = useState<"auto" | "on" | "off">(mode ?? "auto");
  const [h, setH] = useState(resumeHours);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  function save(nextMode: "auto" | "on" | "off", nextHours: number) {
    const before = { m, h };
    setM(nextMode); setH(nextHours); setMsg(null);
    start(async () => {
      const r = await setChatMikaAction(conversationId, nextMode, nextHours);
      if (!r.ok) { setM(before.m); setH(before.h); setMsg(r.message ?? "Couldn't change it."); }
    });
  }
  const active = m === "on" || (m === "auto" && numberOn);
  const status = m === "off" ? "Mika won't answer this lead."
    : !active ? "Mika only drafts here: autopilot is off for this number."
    : handoff ? "Mika handed this chat over. Reply to the lead, then she continues."
    : m === "on" ? (h === 0 ? "Mika answers this lead, even right after the team writes." : `Mika answers this lead and waits ${h} hour${h === 1 ? "" : "s"} after the team writes.`)
    : "Mika answers this lead and waits 3 hours after the team writes.";
  return (
    <div className="field" style={{ border: "1px solid var(--line)", borderRadius: 12, padding: "0.75rem", display: "flex", flexDirection: "column", gap: "0.45rem" }}>
      <label htmlFor={`mika-mode-${conversationId}`} style={{ fontWeight: 600 }}>Mika autopilot for this lead</label>
      <select id={`mika-mode-${conversationId}`} value={m} disabled={!canChange || pending} onChange={(e) => save(e.target.value as "auto" | "on" | "off", h)}>
        <option value="auto">Follow the number ({numberOn ? "on" : "off"})</option>
        <option value="on">Attend this chat</option>
        <option value="off">Stop for this lead</option>
      </select>
      {m === "on" ? (
        <>
          <label htmlFor={`mika-wait-${conversationId}`} className="muted" style={{ fontSize: 13 }}>After the team writes, Mika continues</label>
          <select id={`mika-wait-${conversationId}`} value={h} disabled={!canChange || pending} onChange={(e) => save("on", Number(e.target.value))}>
            {HOURS.map((x) => <option key={x} value={x}>{x === 0 ? "Instantly" : `After ${x} hour${x === 1 ? "" : "s"}`}</option>)}
          </select>
        </>
      ) : null}
      <span className={handoff && active ? "chip warn" : "muted"} style={{ fontSize: 13, whiteSpace: "normal", lineHeight: 1.35 }}>{pending ? "Saving…" : status}</span>
      {msg ? <span className="error" role="alert">{msg}</span> : null}
    </div>
  );
}
