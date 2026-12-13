"use client";
// Mika for one chat (Inbox): follow the number's autopilot switch, make Mika attend this chat (straight
// away or after X hours once the team has written), or stop Mika for this lead.
import { useState, useTransition } from "react";
import { setChatMikaAction } from "@/app/(app)/mika/actions";

const sel = { minHeight: 36, padding: "0 8px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", color: "var(--text)", font: "inherit", fontSize: 14 };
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
  const status = m === "off" ? "Mika is stopped for this lead."
    : !active ? "Mika only drafts here (autopilot is off for this number)."
    : handoff ? "Mika handed this chat over: reply to the lead, then she continues."
    : m === "on" ? (h === 0 ? "Mika attends this chat, even right after the team writes." : `Mika attends this chat; she waits ${h} hour${h === 1 ? "" : "s"} after the team writes.`)
    : "Mika answers here (number autopilot); she waits 3 hours after the team writes.";
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", fontSize: 14 }} aria-label="Mika for this chat">
      <b>Mika</b>
      <select aria-label="Mika for this chat" value={m} disabled={!canChange || pending} style={sel} onChange={(e) => save(e.target.value as "auto" | "on" | "off", h)}>
        <option value="auto">Follow the number ({numberOn ? "autopilot on" : "autopilot off"})</option>
        <option value="on">Attend this chat</option>
        <option value="off">Stop for this lead</option>
      </select>
      {m === "on" ? (
        <select aria-label="When the team has written, Mika continues" value={h} disabled={!canChange || pending} style={sel} onChange={(e) => save("on", Number(e.target.value))}>
          {HOURS.map((x) => <option key={x} value={x}>{x === 0 ? "Instantly after the team" : `After ${x} hour${x === 1 ? "" : "s"}`}</option>)}
        </select>
      ) : null}
      <span className={handoff && active ? "chip warn" : "muted"}>{pending ? "Saving…" : status}</span>
      {msg ? <span className="error" role="alert">{msg}</span> : null}
    </div>
  );
}
