"use client";
// Settings → WhatsApp numbers: the brand's numbers and their state; add a number to link by QR.
// Official numbers are connected with Meta's "Connect WhatsApp" (Embedded Signup).
import { useActionState } from "react";
import { addLinkedNumberAction } from "./whatsapp/actions";
import { ConnectWhatsApp } from "./ConnectWhatsApp";
import { AutopilotSwitch } from "./AutopilotSwitch";

const input = { minHeight: 44, padding: "0 12px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", color: "var(--text)" };
const LINK_LABEL: Record<string, string> = { connected: "Connected", linked: "Linked", pairing: "Waiting for the scan", disconnected: "Reconnecting", logged_out: "Unlinked by the phone: scan again", banned: "Restricted by WhatsApp", wrong_number: "Wrong phone scanned", error: "Problem", unlinked: "Not linked yet" };

export interface NumberView { id: string; display_name: string; phone: string; status: string; kind: string; link_state: string | null; mika_autopilot: boolean }

export function WhatsAppNumbers({ numbers, pipelines, canManage, canLink, signup, autopilot }: { numbers: NumberView[]; pipelines: { key: string; name: string }[]; canManage: boolean; canLink: boolean;
  signup: { appId: string; configId: string; graphVersion: string } | null; autopilot: boolean }) {
  const [s, action, pending] = useActionState(addLinkedNumberAction, null);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {numbers.length === 0 ? <p className="muted" style={{ margin: 0 }}>No WhatsApp numbers yet.</p> : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          {numbers.map((n) => (
            <li key={n.id} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
              <b>{n.display_name}</b> <span>+{n.phone}</span>
              {n.kind === "whatsapp_linked" ? (
                <>
                  <span className="chip plain">Linked by QR</span>
                  <span className={`chip ${n.link_state === "connected" ? "won" : n.link_state === "pairing" || n.link_state === "disconnected" ? "new" : "warn"}`}>{LINK_LABEL[n.link_state ?? "unlinked"] ?? n.link_state}</span>
                  {canManage && n.status !== "disconnected" ? <a href={`/settings/whatsapp/${n.id}`} style={{ marginLeft: "auto" }}>{n.link_state === "connected" ? "Manage →" : "Link this number →"}</a> : null}
                </>
              ) : (
                <><span className="chip plain">Official</span><span className="chip won">{n.status === "active" ? "Connected" : n.status}</span></>
              )}
              {autopilot && n.status !== "disconnected" ? <AutopilotSwitch accountId={n.id} on={n.mika_autopilot} canChange={canManage} /> : null}
            </li>
          ))}
        </ul>
      )}
      {!canManage ? <p className="muted" style={{ margin: 0 }}>Only the owner, a director or someone allowed to manage WhatsApp numbers can add or link numbers.</p> : (
        <>
          <section>
            <h3 style={{ margin: "0 0 4px", fontSize: 15 }}>Connect an official number</h3>
            <p className="muted" style={{ margin: "0 0 8px", fontSize: 14 }}>Sign in with your Meta Business account and choose the number. It uses WhatsApp's official API: no QR, no ban risk.
              Meta bills its message fees to your own business account, so add a payment method in WhatsApp Manager afterwards.</p>
            {signup ? <ConnectWhatsApp {...signup} pipelines={pipelines} /> : <p className="muted" style={{ margin: 0, fontSize: 14 }}>Not switched on on this server yet.</p>}
          </section>
          {canLink ? (
            <details open={s?.message ? true : undefined}>
              <summary style={{ cursor: "pointer", fontWeight: 600, minHeight: 32 }}>Add a number to link by QR (unofficial)</summary>
              <p className="muted" style={{ fontSize: 14 }}>The number works as a linked device, like WhatsApp Web. WhatsApp can restrict or ban numbers used this way.
                Never use it for a Meta Verified number or one on the official API.</p>
              <form key={JSON.stringify(s?.values ?? {})} action={action} style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))" }}>
                <input name="display_name" placeholder="Name (e.g. Licensing)" aria-label="Name of the number" required style={input} defaultValue={s?.values?.display_name} />
                <input name="phone" placeholder="Number with country code" aria-label="Phone number to link" required style={input} defaultValue={s?.values?.phone} />
                <select name="pipeline" aria-label="New contacts go to" style={input} defaultValue={s?.values?.pipeline || pipelines[0]?.key}>
                  {pipelines.map((p) => <option key={p.key} value={p.key}>New contacts → {p.name}</option>)}
                </select>
                <label style={{ gridColumn: "1 / -1", display: "flex", gap: 8, alignItems: "flex-start" }}>
                  <input type="checkbox" name="risk" style={{ marginTop: 4 }} defaultChecked={s?.values?.risk === "on"} />
                  <span>We accept the risk that WhatsApp restricts or bans this number.</span>
                </label>
                <div style={{ gridColumn: "1 / -1", display: "flex", flexDirection: "column", gap: 6 }}>
                  {s?.message ? <p className="error" role="alert" style={{ margin: 0 }}>{s.message}</p> : null}
                  <button className="btn" type="submit" disabled={pending} style={{ alignSelf: "flex-start" }}>{pending ? "Adding…" : "Add and go to linking"}</button>
                </div>
              </form>
            </details>
          ) : <p className="muted" style={{ margin: 0, fontSize: 14 }}>Linking numbers by QR comes with the Business package and above.</p>}
        </>
      )}
    </div>
  );
}
