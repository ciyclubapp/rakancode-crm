"use client";
import { useActionState } from "react";
import { openBrandAction, changePackageAction, changeStatusAction, connectNumberAction, addLinkedNumberAction, numberStatusAction, addWebAddressAction, removeWebAddressAction, setMailFromAction, branchAction, type PlatformResult } from "../../actions";

const input = { minHeight: 44, padding: "0 12px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", color: "var(--text)" };

function Message({ s }: { s: PlatformResult | null }) {
  if (!s?.message) return null;
  return <p className={s.ok ? "" : "error"} role={s.ok ? "status" : "alert"} style={{ margin: 0 }}>{s.message}</p>;
}

export function PackageForm({ brandId, current, packages }: { brandId: string; current: string; packages: { id: string; name: string; summary: string }[] }) {
  const [s, action, pending] = useActionState<PlatformResult | null, FormData>(changePackageAction.bind(null, brandId), null);
  return (
    <form action={action} className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 16 }}>Package</h2>
      {packages.map((p) => (
        <label key={p.id} style={{ display: "flex", gap: 8, alignItems: "flex-start", minHeight: 32 }}>
          <input type="radio" name="package" value={p.id} defaultChecked={p.id === current} style={{ marginTop: 3 }} />
          <span><b>{p.name}</b>{p.id === current ? <span className="muted"> · current</span> : null}<span className="muted" style={{ display: "block", fontSize: 13 }}>{p.summary}</span></span>
        </label>
      ))}
      <input name="reason" placeholder="Reason (e.g. paid for Global, trial ended)" aria-label="Reason" required style={input} />
      <Message s={s} />
      <button className="btn primary" type="submit" disabled={pending}>{pending ? "Saving…" : "Change package"}</button>
    </form>
  );
}

export function StatusForm({ brandId, current }: { brandId: string; current: string }) {
  const [s, action, pending] = useActionState<PlatformResult | null, FormData>(changeStatusAction.bind(null, brandId), null);
  const opts: [string, string, string][] = [
    ["active", "Active", "Normal use."],
    ["read_only", "Read-only", "People can sign in and look; changes are paused. New leads still arrive."],
    ["closed", "Closed", "Nobody can sign in to it, and its form links stop taking leads. Data is kept."],
  ];
  return (
    <form action={action} className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 16 }}>Status</h2>
      {opts.map(([v, l, d]) => (
        <label key={v} style={{ display: "flex", gap: 8, alignItems: "flex-start", minHeight: 32 }}>
          <input type="radio" name="status" value={v} defaultChecked={v === current} style={{ marginTop: 3 }} />
          <span><b>{l}</b>{v === current ? <span className="muted"> · current</span> : null}<span className="muted" style={{ display: "block", fontSize: 13 }}>{d}</span></span>
        </label>
      ))}
      <input name="reason" placeholder="Reason" aria-label="Reason" required style={input} />
      <Message s={s} />
      <button className="btn primary" type="submit" disabled={pending}>{pending ? "Saving…" : "Change status"}</button>
    </form>
  );
}

export function SupportVisit({ brandId, brandName }: { brandId: string; brandName: string }) {
  const [s, action, pending] = useActionState<PlatformResult | null, FormData>(openBrandAction.bind(null, brandId), null);
  const d = s?.detail;
  return (
    <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 16 }}>Support visit (read-only)</h2>
      {!d ? (
        <form action={action} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>See {brandName}'s people, pipelines and usage. Your reason is kept in your private visit log; the brand never sees it.</p>
          <input name="reason" placeholder="Why are you opening this brand?" aria-label="Reason" required style={input} />
          <Message s={s} />
          <button className="btn" type="submit" disabled={pending}>{pending ? "Opening…" : "Open"}</button>
        </form>
      ) : (
        <>
          <p className="muted" style={{ margin: 0 }}>Usage: {d.usage.users} people · {d.usage.pipelines} pipelines · {d.usage.countries} countries · {d.usage.branches} branches · {d.usage.leads_this_month} leads this month</p>
          <h3 style={{ margin: "6px 0 0", fontSize: 14 }}>People</h3>
          <ul style={{ margin: 0, paddingLeft: 18 }}>{d.people.map((p) => <li key={p.email}>{p.name ?? p.email} <span className="muted">· {p.email} · {p.is_owner ? "Owner" : p.roles.join(", ")}</span></li>)}</ul>
          <h3 style={{ margin: "6px 0 0", fontSize: 14 }}>Pipelines</h3>
          <ul style={{ margin: 0, paddingLeft: 18 }}>{d.pipelines.map((p) => <li key={p.key}>{p.name} <span className="muted">· {p.leads} leads</span></li>)}</ul>
        </>
      )}
    </section>
  );
}

type NumberRow = { id: string; display_name: string; phone: string; phone_number_id: string | null; waba_id: string | null; status: string; kind: string; link_state: string | null; link_detail: string | null };

const LINK_LABEL: Record<string, string> = { connected: "Connected", linked: "Linked", pairing: "Waiting for the scan", disconnected: "Reconnecting", logged_out: "Unlinked by the phone: scan again", banned: "Restricted by WhatsApp", wrong_number: "Wrong phone scanned", error: "Problem", unlinked: "Not linked yet" };

function NumberStatus({ brandId, n }: { brandId: string; n: NumberRow }) {
  const [s, action, pending] = useActionState<PlatformResult | null, FormData>(numberStatusAction.bind(null, brandId, n.id), null);
  return (
    <form action={action} style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
      <select name="status" defaultValue={n.status} aria-label={`Status of ${n.display_name}`} style={input}>
        <option value="active">Active</option><option value="paused">Paused</option><option value="disconnected">Disconnected</option>
      </select>
      <input name="reason" placeholder="Reason" aria-label="Reason" required style={{ ...input, flex: 1, minWidth: 120 }} />
      <button className="btn" type="submit" disabled={pending}>Save</button>
      <Message s={s} />
    </form>
  );
}

export function WhatsAppNumbers({ brandId, numbers, pipelines }: { brandId: string; numbers: NumberRow[]; pipelines: { key: string; name: string }[] }) {
  const [s, action, pending] = useActionState<PlatformResult | null, FormData>(connectNumberAction.bind(null, brandId), null);
  return (
    <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 16 }}>WhatsApp numbers</h2>
      {numbers.length === 0 ? <p className="muted" style={{ margin: 0 }}>None connected.</p> : null}
      {numbers.map((n) => (
        <div key={n.id} style={{ display: "flex", flexDirection: "column", gap: 6, borderBottom: "1px solid var(--line)", paddingBottom: 8 }}>
          {n.kind === "whatsapp_linked" ? (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <b>{n.display_name}</b> · +{n.phone} <span className="chip plain">Linked by QR</span>
              <span className={`chip ${n.link_state === "connected" ? "won" : n.link_state === "pairing" || n.link_state === "disconnected" ? "new" : "warn"}`}>{LINK_LABEL[n.link_state ?? "unlinked"] ?? n.link_state}</span>
              <span className="muted" style={{ fontSize: 13 }}>· {n.status}</span>
              <a href={`/platform/brands/${brandId}/link/${n.id}`} style={{ marginLeft: "auto" }}>{n.link_state === "connected" ? "Manage link →" : "Link this number →"}</a>
            </div>
          ) : (
            <div><b>{n.display_name}</b> · +{n.phone} <span className="chip plain">Official API</span> <span className="muted" style={{ fontSize: 13 }}>· number ID {n.phone_number_id} · WABA {n.waba_id} · {n.status}</span></div>
          )}
          <NumberStatus brandId={brandId} n={n} />
        </div>
      ))}
      <form action={action} style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))" }}>
        <input name="display_name" placeholder="Name (e.g. B2C line)" aria-label="Name" required style={input} />
        <input name="phone" placeholder="Number with country code" aria-label="Phone number" required style={input} />
        <input name="phone_number_id" placeholder="Phone number ID (from Meta)" aria-label="Phone number ID" inputMode="numeric" required style={input} />
        <input name="waba_id" placeholder="WhatsApp Business Account ID" aria-label="WhatsApp Business Account ID" inputMode="numeric" required style={input} />
        <select name="pipeline" aria-label="New contacts go to" style={input} defaultValue={pipelines[0]?.key}>
          {pipelines.map((p) => <option key={p.key} value={p.key}>New contacts → {p.name}</option>)}
        </select>
        <input name="reason" placeholder="Reason" aria-label="Reason" required style={input} />
        <div style={{ gridColumn: "1 / -1", display: "flex", flexDirection: "column", gap: 6 }}>
          <Message s={s} />
          <button className="btn primary" type="submit" disabled={pending} style={{ alignSelf: "flex-start" }}>{pending ? "Connecting…" : "Connect official number"}</button>
        </div>
      </form>
      <LinkedNumberForm brandId={brandId} pipelines={pipelines} />
    </section>
  );
}

function LinkedNumberForm({ brandId, pipelines }: { brandId: string; pipelines: { key: string; name: string }[] }) {
  const [s, action, pending] = useActionState<PlatformResult | null, FormData>(addLinkedNumberAction.bind(null, brandId), null);
  return (
    <details style={{ borderTop: "1px solid var(--line)", paddingTop: 8 }}>
      <summary style={{ cursor: "pointer", fontWeight: 600, minHeight: 32 }}>Add a number to link by QR (unofficial)</summary>
      <p className="muted" style={{ fontSize: 14 }}>The number works as a linked device, like WhatsApp Web, through the Rakancode gateway. WhatsApp can restrict
        or ban numbers used this way. Never use it for a Meta Verified number or one on the official API.</p>
      <form action={action} style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))" }}>
        <input name="display_name" placeholder="Name (e.g. Licensing)" aria-label="Name of the linked number" required style={input} />
        <input name="phone" placeholder="Number with country code" aria-label="Linked phone number" required style={input} />
        <select name="pipeline" aria-label="New contacts on the linked number go to" style={input} defaultValue={pipelines[0]?.key}>
          {pipelines.map((p) => <option key={p.key} value={p.key}>New contacts → {p.name}</option>)}
        </select>
        <input name="reason" placeholder="Reason" aria-label="Reason to add the linked number" required style={input} />
        <label style={{ gridColumn: "1 / -1", display: "flex", gap: 8, alignItems: "flex-start" }}>
          <input type="checkbox" name="risk" style={{ marginTop: 4 }} />
          <span>The brand accepts the risk that WhatsApp restricts or bans this number.</span>
        </label>
        <div style={{ gridColumn: "1 / -1", display: "flex", flexDirection: "column", gap: 6 }}>
          <Message s={s} />
          <button className="btn" type="submit" disabled={pending} style={{ alignSelf: "flex-start" }}>{pending ? "Adding…" : "Add and go to linking"}</button>
        </div>
      </form>
    </details>
  );
}

function RemoveAddress({ brandId, host }: { brandId: string; host: string }) {
  const [s, action, pending] = useActionState<PlatformResult | null, FormData>(removeWebAddressAction.bind(null, brandId, host), null);
  return (
    <form action={action} style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
      <b style={{ minWidth: 200 }}>{host}</b>
      <input name="reason" placeholder="Reason to remove" aria-label={`Reason to remove ${host}`} required style={{ ...input, flex: 1, minWidth: 140 }} />
      <button className="btn" type="submit" disabled={pending}>Remove</button>
      <Message s={s} />
    </form>
  );
}

export function WebAddresses({ brandId, hosts, included }: { brandId: string; hosts: string[]; included: boolean }) {
  const [s, action, pending] = useActionState<PlatformResult | null, FormData>(addWebAddressAction.bind(null, brandId), null);
  return (
    <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 16 }}>Web addresses</h2>
      <p className="muted" style={{ margin: 0, fontSize: 14 }}>Sign-in pages at these addresses show this brand's name, logo and colour, and signing in there opens this brand.
        {included ? "" : " Their package doesn't include their own web address yet, so these won't show until they're on Network or Global."}</p>
      {hosts.length === 0 ? <p className="muted" style={{ margin: 0 }}>None yet.</p> : hosts.map((h) => <RemoveAddress key={h} brandId={brandId} host={h} />)}
      <form action={action} style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))" }}>
        <input name="host" placeholder="crm.yourbrand.com" aria-label="Web address" required style={input} />
        <input name="reason" placeholder="Reason" aria-label="Reason" required style={input} />
        <div style={{ gridColumn: "1 / -1", display: "flex", flexDirection: "column", gap: 6 }}>
          <Message s={s} />
          <button className="btn primary" type="submit" disabled={pending} style={{ alignSelf: "flex-start" }}>{pending ? "Adding…" : "Add address"}</button>
        </div>
      </form>
    </section>
  );
}

type BranchLine = { id: string; name: string; type_label: string; status: string; suspended_by: string | null; people: number; open_leads: number };

function BranchButton({ brandId, unitId, what, label }: { brandId: string; unitId: string; what: "suspend" | "resume" | "delete"; label: string }) {
  const [s, action, pending] = useActionState<PlatformResult | null, FormData>(branchAction.bind(null, brandId, unitId, what), null);
  return (
    <form action={action} style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
      <input name="reason" placeholder={`Reason to ${what}`} aria-label={`Reason to ${what}`} required style={{ ...input, flex: 1, minWidth: 160 }} />
      <button className="btn" type="submit" disabled={pending}>{label}</button>
      <Message s={s} />
    </form>
  );
}

export function PlatformBranches({ brandId, branches }: { brandId: string; branches: BranchLine[] }) {
  return (
    <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 16 }}>Branches</h2>
      <p className="muted" style={{ margin: 0, fontSize: 14 }}>Suspending here counts as HQ: nobody in the branch keeps access, and only HQ (the brand owner) or you can resume it. Delete works only for an empty branch.</p>
      {branches.filter((b) => b.type_label !== "HQ").length === 0 ? <p className="muted" style={{ margin: 0 }}>No branches besides HQ.</p> : null}
      {branches.filter((b) => b.type_label !== "HQ").map((b) => (
        <div key={b.id} style={{ display: "flex", flexDirection: "column", gap: 6, borderBottom: "1px solid var(--line)", paddingBottom: 8 }}>
          <div><b>{b.name}</b> <span className="muted" style={{ fontSize: 13 }}>· {b.type_label} · {b.status}{b.status === "suspended" ? ` by ${b.suspended_by === "hq" ? "HQ" : "its owner"}` : ""} · {b.people} people · {b.open_leads} open leads</span></div>
          {b.status === "suspended" ? <BranchButton brandId={brandId} unitId={b.id} what="resume" label="Resume" />
            : b.status !== "closed" ? <BranchButton brandId={brandId} unitId={b.id} what="suspend" label="Suspend" /> : null}
          <BranchButton brandId={brandId} unitId={b.id} what="delete" label="Delete" />
        </div>
      ))}
    </section>
  );
}

export function MailFrom({ brandId, current, allowed }: { brandId: string; current: string | null; allowed: boolean }) {
  const [s, action, pending] = useActionState<PlatformResult | null, FormData>(setMailFromAction.bind(null, brandId), null);
  return (
    <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 16 }}>Sending address</h2>
      <p className="muted" style={{ margin: 0, fontSize: 14 }}>
        {current ? <>Emails come from <b>{current}</b>{allowed ? "." : " once it's allowed on this server; until then, from Rakancode's address."}</> : "Emails come from Rakancode's address (no-reply@mail.rakancode.com) with this brand's name."}
        {" "}The domain must be set up for sending in Cloudflare Email Service first.
      </p>
      <form action={action} style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))" }}>
        <input name="mail_from" defaultValue={current ?? ""} placeholder="no-reply@mail.yourbrand.com" aria-label="Sending address" style={input} />
        <input name="reason" placeholder="Reason" aria-label="Reason" required style={input} />
        <div style={{ gridColumn: "1 / -1", display: "flex", flexDirection: "column", gap: 6 }}>
          <Message s={s} />
          <button className="btn primary" type="submit" disabled={pending} style={{ alignSelf: "flex-start" }}>{pending ? "Saving…" : "Save"}</button>
        </div>
      </form>
    </section>
  );
}
