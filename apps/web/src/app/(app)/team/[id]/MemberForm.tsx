"use client";
import { useActionState, useState, type ReactNode } from "react";
import { saveMemberAction, removeMemberAction, type InviteResult } from "../actions";

export function MemberForm({ membershipId, children }: { membershipId: string; children: ReactNode }) {
  // Each save gets a number, and the form is drawn afresh from the saved values after it. Without this,
  // React resets the form after the action and the role menus (held in state) jump back to what they
  // first showed, until the page is reloaded.
  const [state, action, pending] = useActionState<(InviteResult & { n: number }) | null, FormData>(
    async (prev, fd) => ({ ...(await saveMemberAction(membershipId, prev, fd)), n: (prev?.n ?? 0) + 1 }), null);
  return (
    <form key={state?.n ?? 0} action={action} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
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
