"use client";
import { useActionState, useEffect, useState } from "react";
import type { LinkStatus } from "@/lib/linkStatus";

const input = { minHeight: 44, padding: "0 12px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", color: "var(--text)" };

const TEXT: Record<string, string> = {
  unlinked: "Not linked yet.",
  pairing: "Waiting for the phone to scan.",
  linked: "Scanned. Finishing the link…",
  connected: "Connected. Messages to this number now arrive in the Inbox.",
  disconnected: "Linked, reconnecting to WhatsApp. This usually takes seconds.",
  logged_out: "The phone unlinked this device. Link it again.",
  banned: "WhatsApp has restricted this number.",
  wrong_number: "A different phone scanned, so it was unlinked again. Scan with the right phone.",
  error: "Something went wrong. Try linking again.",
};

/**
 * Linking a number by QR: start (QR or 8-character code), follow the gateway, unlink. Used by the brand's
 * Settings and by the Platform console; each passes its own server actions. needReason: the console asks
 * for a reason (kept in the private log); the brand's own actions go to its audit log without one.
 */
export function LinkPanel({ phone, initialState, initialDetail, startAction, statusAction, unlinkAction, needReason }: {
  phone: string; initialState: string; initialDetail: string | null; needReason: boolean;
  startAction: (prev: LinkStatus | null, form: FormData) => Promise<LinkStatus>;
  statusAction: () => Promise<LinkStatus>;
  unlinkAction: (prev: LinkStatus | null, form: FormData) => Promise<LinkStatus>;
}) {
  const [started, start, starting] = useActionState<LinkStatus | null, FormData>(startAction, null);
  const [unlinked, unlink, unlinking] = useActionState<LinkStatus | null, FormData>(unlinkAction, null);
  const [st, setSt] = useState<LinkStatus>({ ok: true, state: initialState, detail: initialDetail ?? undefined });

  useEffect(() => { if (started?.ok) setSt(started); }, [started]);
  useEffect(() => { if (unlinked?.ok) setSt(unlinked); }, [unlinked]);
  // Follow the gateway while a scan is expected (the QR changes about every 20 seconds).
  useEffect(() => {
    if (!["pairing", "linked", "disconnected"].includes(st.state ?? "")) return;
    const t = setInterval(async () => {
      const r = await statusAction();
      if (r.state) setSt(r);
    }, 3000);
    return () => clearInterval(t);
  }, [st.state, statusAction]);

  const state = st.state ?? "unlinked";
  const live = state === "connected" || state === "disconnected" || state === "linked";
  return (
    <>
      <section className="card" aria-live="polite" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>Status</h2>
        <p style={{ margin: 0 }}><b>{TEXT[state] ?? state}</b>{st.detail ? <span className="muted"> ({st.detail})</span> : null}</p>
        {state === "pairing" && st.qrSvg ? (
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
            <div aria-label="QR code to scan" role="img" style={{ width: 264, height: 264, background: "#fff", padding: 8, borderRadius: 12 }} dangerouslySetInnerHTML={{ __html: st.qrSvg }} />
            <ol style={{ margin: 0, paddingLeft: 18, maxWidth: 340, lineHeight: 1.6 }}>
              <li>On the phone for <b>+{phone}</b>, open WhatsApp (or WhatsApp Business).</li>
              <li>Tap ⋮ or Settings → <b>Linked devices</b> → <b>Link a device</b>.</li>
              <li>Point the phone at this code. It refreshes by itself.</li>
            </ol>
          </div>
        ) : null}
        {state === "pairing" && st.pairCode ? (
          <div>
            <p style={{ margin: "0 0 6px" }}>On the phone for <b>+{phone}</b>: WhatsApp → Linked devices → Link a device → <b>Link with phone number instead</b>, then type:</p>
            <p style={{ fontSize: 32, fontWeight: 800, letterSpacing: "0.2em", margin: 0, fontVariantNumeric: "tabular-nums" }}>{st.pairCode.slice(0, 4)}-{st.pairCode.slice(4)}</p>
          </div>
        ) : null}
        {st.message ? <p className={st.ok ? "" : "error"} role={st.ok ? "status" : "alert"} style={{ margin: 0 }}>{st.message}</p> : null}
      </section>

      {!live ? (
        <form action={start} className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 16 }}>{state === "pairing" ? "Start again" : "Link the number"}</h2>
          <fieldset style={{ border: 0, padding: 0, margin: 0, display: "flex", gap: 16, flexWrap: "wrap" }}>
            <legend className="muted" style={{ marginBottom: 6 }}>How will the phone link?</legend>
            <label style={{ display: "flex", gap: 6, alignItems: "center", minHeight: 32 }}><input type="radio" name="method" value="qr" defaultChecked /> Scan a QR code</label>
            <label style={{ display: "flex", gap: 6, alignItems: "center", minHeight: 32 }}><input type="radio" name="method" value="code" /> Type an 8-character code</label>
          </fieldset>
          {needReason ? <input name="reason" placeholder="Reason (kept in your private log)" aria-label="Reason to link" required style={input} /> : null}
          {started && !started.ok ? <p className="error" role="alert" style={{ margin: 0 }}>{started.message}</p> : null}
          <button className="btn primary" type="submit" disabled={starting} style={{ alignSelf: "flex-start" }}>{starting ? "Getting ready…" : "Show the code"}</button>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>Have the phone ready: the code is valid for a few minutes. Only the phone for +{phone} can finish the link; any other phone is unlinked straight away.</p>
        </form>
      ) : null}

      {state !== "unlinked" ? (
        <form action={unlink} className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 16 }}>Unlink</h2>
          <p className="muted" style={{ margin: 0 }}>Logs this device out of WhatsApp and deletes its keys. Chats stay in the CRM.</p>
          {needReason ? <input name="reason" placeholder="Reason to unlink" aria-label="Reason to unlink" required style={input} /> : null}
          {unlinked && !unlinked.ok ? <p className="error" role="alert" style={{ margin: 0 }}>{unlinked.message}</p> : null}
          <button className="btn" type="submit" disabled={unlinking} style={{ alignSelf: "flex-start" }}>{unlinking ? "Unlinking…" : "Unlink this number"}</button>
        </form>
      ) : null}
    </>
  );
}
