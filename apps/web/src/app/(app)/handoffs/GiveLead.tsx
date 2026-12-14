"use client";
// "Give to someone": choose a person; when they work another pipeline, the lead moves there for them.
// The lead becomes theirs, any open hand-off waits for them, and they're alerted.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { giveChoicesAction, giveLeadAction } from "./actions";
import type { GiveChoice } from "@rakancode/core";

export function GiveLead({ leadId, compact }: { leadId: string; compact?: boolean }) {
  const [choices, setChoices] = useState<GiveChoice[] | null>(null);
  const [pick, setPick] = useState("");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const key = (c: GiveChoice) => `${c.membershipId}|${c.moveTo?.id ?? ""}`;
  if (!choices) {
    return (
      <span style={{ display: "inline-flex", flexDirection: "column", gap: 4 }}>
        <button type="button" className="btn" disabled={pending} onClick={() => start(async () => {
          const c = await giveChoicesAction(leadId); setChoices(c); setPick(c[0] ? key(c[0]) : "");
        })}>{pending ? "Loading…" : compact ? "Give to…" : "Give to someone"}</button>
        {msg ? <span className={msg.ok ? "ok" : "error"} role="status" style={{ fontSize: 13 }}>{msg.text}</span> : null}
      </span>
    );
  }
  return (
    <form style={{ display: "flex", flexDirection: "column", gap: 8, flexBasis: "100%" }} onSubmit={(e) => {
      e.preventDefault();
      const c = choices.find((x) => key(x) === pick);
      if (!c) return;
      start(async () => {
        const r = await giveLeadAction(leadId, c.membershipId, c.moveTo?.id ?? null, note);
        setMsg({ ok: r.ok, text: r.message ?? (r.ok ? "Given." : "Couldn't give it.") });
        if (r.ok) { setChoices(null); setNote(""); router.refresh(); }
      });
    }}>
      {choices.length ? (
        <>
          <label className="field">Give to
            <select value={pick} onChange={(e) => setPick(e.target.value)}>
              {choices.map((c) => <option key={key(c)} value={key(c)}>{c.name}{c.moveTo ? ` (moves to ${c.moveTo.name})` : ""}</option>)}
            </select>
          </label>
          <label className="field">Note (optional)
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="e.g. asked about investment, please call her" />
          </label>
        </>
      ) : <p className="muted" style={{ margin: 0 }}>Nobody else can take this lead yet. Invite them in Team &amp; roles first.</p>}
      <div style={{ display: "flex", gap: 8 }}>
        {choices.length ? <button className="btn primary" type="submit" disabled={pending || !pick}>{pending ? "Giving…" : "Give"}</button> : null}
        <button className="btn" type="button" onClick={() => setChoices(null)}>Cancel</button>
      </div>
      {msg ? <p className={msg.ok ? "ok" : "error"} role="status" style={{ margin: 0 }}>{msg.text}</p> : null}
    </form>
  );
}
