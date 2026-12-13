"use client";
import { useActionState, useState, type ReactNode } from "react";
import { saveMemberAction, removeMemberAction, type InviteResult } from "../actions";

export function MemberForm({ membershipId, children }: { membershipId: string; children: ReactNode }) {
  const [state, action, pending] = useActionState<InviteResult | null, FormData>(saveMemberAction.bind(null, membershipId), null);
  return (
    <form action={action} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {children}
      {state?.message ? <p className={state.ok ? "" : "error"} role={state.ok ? "status" : "alert"} style={{ margin: 0 }}>{state.message}</p> : null}
      <button className="btn primary" type="submit" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
    </form>
  );
}

export function RemoveButton({ membershipId, name, openLeads }: { membershipId: string; name: string; openLeads: number }) {
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  if (!confirming) return <button type="button" className="btn" onClick={() => setConfirming(true)}>Remove from team</button>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <p style={{ margin: 0 }}>Remove {name}? They lose access at once. Their history stays{openLeads ? `, and their ${openLeads} open lead${openLeads === 1 ? "" : "s"} go to colleagues` : ""}.</p>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="btn primary" disabled={pending} onClick={async () => { setPending(true); const r = await removeMemberAction(membershipId); if (r && !r.ok) setMessage(r.message ?? "Not removed."); setPending(false); }}>
          {pending ? "Removing…" : "Yes, remove"}
        </button>
        <button type="button" className="btn" onClick={() => setConfirming(false)}>Keep</button>
      </div>
      {message ? <span className="error">{message}</span> : null}
    </div>
  );
}
