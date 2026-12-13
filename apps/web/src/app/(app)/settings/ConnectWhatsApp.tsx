"use client";
// "Connect WhatsApp": Meta's Embedded Signup pop-up (decision 0009). The brand signs in with its own Meta
// Business account, picks or creates its WhatsApp Business Account and number, and Meta hands back a
// one-off code plus the chosen IDs. The server finishes the rest (connectOfficialNumberAction).
import { useEffect, useRef, useState } from "react";
import { connectOfficialNumberAction } from "./whatsapp/actions";

declare global {
  interface Window {
    FB?: { init(o: Record<string, unknown>): void; login(cb: (r: { authResponse?: { code?: string } | null }) => void, o: Record<string, unknown>): void };
    fbAsyncInit?: () => void;
  }
}

const input = { minHeight: 44, padding: "0 12px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", color: "var(--text)" };
type Session = { wabaId: string; phoneNumberId: string; businessId: string | null; event: string };

export function ConnectWhatsApp({ appId, configId, graphVersion, pipelines }: { appId: string; configId: string; graphVersion: string; pipelines: { key: string; name: string }[] }) {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pipeline, setPipeline] = useState(pipelines[0]?.key ?? "");
  const session = useRef<Session | null>(null);
  const code = useRef<string | null>(null);

  useEffect(() => {
    // Meta's numbers and IDs arrive as a message event from the pop-up.
    const onMessage = (e: MessageEvent) => {
      let host = "";
      try { host = new URL(e.origin).hostname; } catch { return; }
      if (!/(^|\.)facebook\.com$/.test(host)) return;
      let d: { type?: string; event?: string; data?: Record<string, string> };
      try { d = typeof e.data === "string" ? JSON.parse(e.data) : e.data; } catch { return; }
      if (d?.type !== "WA_EMBEDDED_SIGNUP") return;
      if (d.event === "CANCEL") { setBusy(false); setMsg({ ok: false, text: "Connect WhatsApp was closed before the end. Nothing was changed." }); return; }
      if (d.event === "ERROR") { setBusy(false); setMsg({ ok: false, text: `Meta reported a problem: ${d.data?.error_message ?? "please try again"}.` }); return; }
      if (d.event?.startsWith("FINISH") && d.data?.waba_id) {
        session.current = { wabaId: d.data.waba_id, phoneNumberId: d.data.phone_number_id ?? "", businessId: d.data.business_id ?? null, event: d.event };
        void finish();
      }
    };
    window.addEventListener("message", onMessage);
    if (window.FB) { setReady(true); } else {
      window.fbAsyncInit = () => { window.FB!.init({ appId, autoLogAppEvents: true, xfbml: false, version: graphVersion }); setReady(true); };
      if (!document.getElementById("facebook-jssdk")) {
        const s = document.createElement("script");
        s.id = "facebook-jssdk"; s.async = true; s.defer = true; s.crossOrigin = "anonymous";
        s.src = "https://connect.facebook.net/en_US/sdk.js";
        document.body.appendChild(s);
      }
    }
    return () => window.removeEventListener("message", onMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appId, graphVersion]);

  // Both halves (the code from FB.login and the IDs from the message event) arrive separately; go when both are here.
  async function finish() {
    const s = session.current, c = code.current;
    if (!s || !c) return;
    session.current = null; code.current = null;
    if (!s.phoneNumberId) { setBusy(false); setMsg({ ok: false, text: "No phone number was chosen. Please try again and add a number in the last step." }); return; }
    const r = await connectOfficialNumberAction({ code: c, wabaId: s.wabaId, phoneNumberId: s.phoneNumberId, businessId: s.businessId, event: s.event, pipeline });
    setBusy(false);
    setMsg({ ok: r.ok, text: r.message });
  }

  function start() {
    if (!window.FB || busy) return;
    // A fresh attempt: forget any half from an earlier, abandoned one.
    session.current = null; code.current = null;
    setMsg(null); setBusy(true);
    window.FB.login((r) => {
      if (!r.authResponse?.code) { setBusy(false); setMsg((m) => m ?? { ok: false, text: "Connect WhatsApp was closed before the end. Nothing was changed." }); return; }
      code.current = r.authResponse.code;
      void finish();
    }, { config_id: configId, response_type: "code", override_default_response_type: true, extras: { setup: {} } });
  }

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
      {pipelines.length > 1 ? (
        <select aria-label="New contacts on the official number go to" value={pipeline} onChange={(e) => setPipeline(e.target.value)} style={input}>
          {pipelines.map((p) => <option key={p.key} value={p.key}>New contacts → {p.name}</option>)}
        </select>
      ) : null}
      <button className="btn" type="button" onClick={start} disabled={!ready || busy}>{busy ? "Connecting…" : ready ? "Connect WhatsApp" : "Loading…"}</button>
      {msg ? <p className={msg.ok ? "ok" : "error"} role={msg.ok ? "status" : "alert"} style={{ margin: 0, flexBasis: "100%" }}>{msg.text}</p> : null}
    </div>
  );
}
