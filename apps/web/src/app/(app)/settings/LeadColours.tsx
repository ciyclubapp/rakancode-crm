"use client";
// Settings → Lead colours (decision 0014): when a lead counts as late, and what each colour means.
import { useState, useTransition } from "react";
import type { LeadClockInput } from "@rakancode/core";
import { LEAD_COLOURS, LEAD_STATUS, LeadDot, LeadTagChip } from "@/components/LeadStatus";
import { saveLeadClockAction } from "./leadColourActions";

const DAYS = [[1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"], [6, "Sat"], [0, "Sun"]] as const;
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const toMinutes = (t: string) => { const [h, m] = t.split(":").map(Number); return h! * 60 + m!; };

export function LeadColours({ clock, canEdit }: { clock: LeadClockInput; canEdit: boolean }) {
  const [v, setV] = useState({ late: String(clock.lateHours), start: toTime(clock.workStart), end: toTime(clock.workEnd === 1440 ? 1439 : clock.workEnd), days: clock.workDays, holidays: clock.holidays });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const off = !canEdit || pending;
  const set = (next: Partial<typeof v>) => { setV({ ...v, ...next }); setMsg(null); };
  const holiday = (i: number, next: Partial<{ day: string; name: string }>) => set({ holidays: v.holidays.map((h, j) => (j === i ? { ...h, ...next } : h)) });
  const rules = {
    late: `New or waiting for more than ${v.late || "…"} working hour${v.late === "1" ? "" : "s"}, or no follow-up for 3 working days`,
    act: "The lead is waiting for us, or Mika handed them to a person", new: "Just arrived, nobody has contacted them yet",
    active: "The team or Mika replied last. A note or a stage change by a person counts too", win: "Moved to a won stage", lost: "Marked as lost",
  };
  return (
    <form style={{ display: "flex", flexDirection: "column", gap: 18 }} onSubmit={(e) => {
      e.preventDefault(); setMsg(null);
      start(async () => {
        const r = await saveLeadClockAction({ lateHours: Number(v.late), workStart: toMinutes(v.start), workEnd: toMinutes(v.end), workDays: v.days, holidays: v.holidays });
        setMsg({ ok: r.ok, text: r.ok ? "Saved" : r.message ?? "Couldn't save." });
      });
    }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 14 }}>
        <label className="field" style={{ flex: "1 1 170px" }}>Late after (working hours)<input type="number" min={1} max={72} required value={v.late} disabled={off} onChange={(e) => set({ late: e.target.value })} /></label>
        <label className="field" style={{ flex: "1 1 170px" }}>Work starts<input type="time" required value={v.start} disabled={off} onChange={(e) => set({ start: e.target.value })} /></label>
        <label className="field" style={{ flex: "1 1 170px" }}>Work ends<input type="time" required value={v.end} disabled={off} onChange={(e) => set({ end: e.target.value })} /></label>
      </div>
      <div className="field" role="group" aria-label="Working days">Working days
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {DAYS.map(([d, name]) => (
            <button key={d} type="button" className="lc-day" aria-pressed={v.days.includes(d)} disabled={off}
              onClick={() => set({ days: v.days.includes(d) ? v.days.filter((x) => x !== d) : [...v.days, d] })}>{name}</button>
          ))}
        </div>
      </div>
      <div className="field" role="group" aria-label="Public holidays">Public holidays (not counted)
        {v.holidays.map((h, i) => (
          <div key={i} style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <input type="date" aria-label="Holiday date" required value={h.day} disabled={off} onChange={(e) => holiday(i, { day: e.target.value })} style={{ flex: "0 1 170px" }} />
            <input aria-label="Holiday name" required maxLength={80} placeholder="Name" value={h.name} disabled={off} onChange={(e) => holiday(i, { name: e.target.value })} style={{ flex: "1 1 160px", minWidth: 0 }} />
            <button type="button" className="btn" aria-label={`Remove ${h.name || "holiday"}`} disabled={off} onClick={() => set({ holidays: v.holidays.filter((_, j) => j !== i) })}>Remove</button>
          </div>
        ))}
        {canEdit ? <button type="button" className="btn" style={{ alignSelf: "flex-start" }} disabled={off} onClick={() => set({ holidays: [...v.holidays, { day: "", name: "" }] })}>+ Add holiday</button> : null}
      </div>
      {canEdit ? (
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <button type="submit" className="btn primary" disabled={off}>{pending ? "Saving…" : "Save"}</button>
          {msg ? <span className={msg.ok ? "ok" : "error"} role="status">{msg.text}</span> : null}
        </div>
      ) : null}
      <div className="lc-rules" aria-label="What each colour means">
        {LEAD_COLOURS.map((c) => <div key={c}><span><LeadDot colour={c} /><strong>{LEAD_STATUS[c].label}</strong></span><span>{rules[c]}</span></div>)}
        <div><span><LeadTagChip tag="mika" /></span><span>Extra tag: Mika is replying. It goes away when a person takes over</span></div>
        <div><span><LeadTagChip tag="kiv" /></span><span>Extra tag: no answer after Mika&apos;s reminders. Stays green, never turns red</span></div>
      </div>
    </form>
  );
}
