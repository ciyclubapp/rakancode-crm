"use client";
// The invite form; after sending, the link is shown once with WhatsApp and copy buttons.
import { useActionState, useState, type ReactNode } from "react";
import { inviteAction, newLinkAction, type InviteResult } from "./actions";

export function LinkOnce({ r }: { r: InviteResult }) {
  const [copied, setCopied] = useState(false);
  if (!r.url) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: 12, borderRadius: 8, background: "var(--hero)" }}>
      <b>{r.emailedTo ? `Invitation emailed to ${r.emailedTo}.` : `Send ${r.name?.split(" ")[0] ?? "them"} this link.`} The link is shown only now and works for 14 days.</b>
      {r.emailFailed ? <span className="error">The email couldn't be sent. Send the link by WhatsApp or copy it instead.</span> : null}
      <code style={{ overflowWrap: "anywhere", fontSize: 13 }}>{r.url}</code>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {r.whatsapp ? <a className="btn primary" href={r.whatsapp} target="_blank" rel="noopener">Send by WhatsApp</a> : null}
        <button type="button" className="btn" onClick={async () => { await navigator.clipboard.writeText(r.url!); setCopied(true); }}>{copied ? "Copied" : "Copy link"}</button>
      </div>
    </div>
  );
}

export function InviteForm({ children }: { children: ReactNode }) {
  const [state, action, pending] = useActionState<InviteResult | null, FormData>(inviteAction, null);
  const [key, setKey] = useState(0);
  if (state?.ok) {
    return (
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <LinkOnce r={state} />
        <button type="button" className="btn" onClick={() => { setKey((k) => k + 1); location.reload(); }}>Invite someone else</button>
      </div>
    );
  }
  return (
    <form key={key} action={action} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {children}
      {state?.message ? <p className="error" role="alert" style={{ margin: 0 }}>{state.message}</p> : null}
      <button className="btn primary" type="submit" disabled={pending}>{pending ? "Inviting…" : "Invite"}</button>
    </form>
  );
}

export function NewLinkButton({ invitationId }: { invitationId: string }) {
  const [r, setR] = useState<InviteResult | null>(null);
  const [pending, setPending] = useState(false);
  if (r?.url) return <LinkOnce r={r} />;
  return (
    <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
      <button type="button" className="btn" disabled={pending} onClick={async () => { setPending(true); setR(await newLinkAction(invitationId)); setPending(false); }}>
        {pending ? "Making…" : "New link"}
      </button>
      {r?.message ? <span className="error">{r.message}</span> : null}
    </span>
  );
}
