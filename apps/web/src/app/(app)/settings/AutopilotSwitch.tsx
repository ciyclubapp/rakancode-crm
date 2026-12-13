"use client";
// Mika autopilot for one WhatsApp number: when on, Mika answers new messages herself, introduces herself as
// the brand's virtual assistant, never gives prices or grants, and hands chats to the team when needed.
import { useState, useTransition } from "react";
import { setAutopilotAction } from "./whatsapp/actions";

export function AutopilotSwitch({ accountId, on, canChange }: { accountId: string; on: boolean; canChange: boolean }) {
  const [value, setValue] = useState(on);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  function toggle() {
    const next = !value;
    if (next && !confirm("Switch on Mika autopilot for this number?\n\nMika will answer new WhatsApp messages herself, as the virtual assistant. She never gives prices or grants, steps back for 3 hours when someone from the team writes in a chat (each chat can be changed in the Inbox), and hands chats to the team when a lead needs a person.")) return;
    setMsg(null);
    start(async () => {
      const r = await setAutopilotAction(accountId, next);
      if (r.ok) setValue(next); else setMsg(r.message ?? "Couldn't change it.");
    });
  }
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexBasis: "100%" }}>
      <button type="button" role="switch" aria-checked={value} aria-label="Mika autopilot" disabled={!canChange || pending} onClick={toggle}
        style={{ width: 44, height: 26, borderRadius: 13, border: "1px solid var(--line)", background: value ? "var(--accent)" : "var(--soft)", position: "relative", cursor: canChange ? "pointer" : "default", padding: 0 }}>
        <span style={{ position: "absolute", top: 2, left: value ? 20 : 2, width: 20, height: 20, borderRadius: 10, background: "#fff", transition: "left .15s", boxShadow: "0 1px 2px rgba(0,0,0,.3)" }} />
      </button>
      <span><b>Mika autopilot</b> <span className="muted">{pending ? "saving…" : value ? "On: Mika answers new messages" : "Off: Mika only drafts"}</span></span>
      {msg ? <span className="error" role="alert">{msg}</span> : null}
    </span>
  );
}
