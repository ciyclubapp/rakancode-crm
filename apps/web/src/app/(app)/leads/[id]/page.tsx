// One lead: who, where it stands, its fields, and its timeline. Phone first.
import { notFound } from "next/navigation";
import { withBrand, getLead, listNumbers, conversationForLead, getLeadInsight, branchChoices, getHandoffSettings, ownershipHistory, followupForLead } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireContext, allowed, allowedForLead } from "@/lib/context";
import { addNoteAction } from "../actions";
import { openLeadChatAction } from "../../inbox/actions";
import { StagePicker, FieldEditor } from "./LeadControls";
import { HandToBranch } from "../../handoffs/HandToBranch";
import { GiveLead } from "../../handoffs/GiveLead";
import { MikaLeadCard } from "@/components/MikaLeadCard";
import { mikaStatus } from "@/lib/ai";

const KIND: Record<string, string> = {
  arrived: "Arrived", repeat_enquiry: "Enquired again", stage: "Moved", owner: "Handed to", note: "Note", field: "Updated", outcome: "Closed",
};

function when(iso: string): string {
  return new Intl.DateTimeFormat("en-MY", { timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const c = await requireContext();
  const found = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, async (tx) => {
    const l = await getLead(tx, c.access, c.allCountries, id, allowed(c, "prices.see"));
    if (!l) return null;
    const branchesOn = c.packageFeatures.includes("handoff_timer") && allowedForLead(c, "leads.reassign", l) && !c.readOnly && l.outcome === "open";
    return { lead: l, numbers: (await listNumbers(tx, c.brand.id)).filter((n) => n.status === "active"), chat: await conversationForLead(tx, c.brand.id, l.id), insight: await getLeadInsight(tx, c.brand.id, l.id),
      branches: branchesOn ? await branchChoices(tx, c.brand.id, l.id) : [], handoff: branchesOn ? await getHandoffSettings(tx, c.brand.id) : null,
      owners: await ownershipHistory(tx, c.brand.id, l.id),
      followup: await followupForLead(tx, c.brand.id, l.id),
      kivAt: (await tx.query<{ kiv_at: string | null }>("SELECT kiv_at::text FROM leads WHERE brand_id = $1 AND id = $2", [c.brand.id, l.id]))[0]?.kiv_at ?? null,
      unitName: (await tx.query<{ name: string }>("SELECT u.name FROM leads l JOIN units u ON u.id = l.unit_id WHERE l.id = $1", [l.id]))[0]?.name ?? null };
  });
  if (!found) notFound();
  const { lead, numbers, chat, insight, branches, handoff, unitName, owners, followup, kivAt } = found;
  // Mika's first contact (decision 0013), in a few words.
  const STEP = ["first message due", "first message sent · reminder due", "reminder sent · last reminder due", "two reminders sent · KIV due"];
  const followupLine = !followup ? null
    : followup.status === "active" ? `Mika's first contact: ${STEP[followup.step]} ${when(followup.next_at)}${followup.last_error ? ` (last try: ${followup.last_error})` : ""}`
    : followup.status === "failed" ? `Mika's first contact didn't go out: ${followup.stop_reason ?? "unknown"}`
    : followup.status === "done" ? null
    : `Mika's first contact stopped: ${followup.stop_reason ?? followup.status}`;
  const mika = mikaStatus(c.packageFeatures);
  const mayEdit = allowed(c, "leads.edit", { country: lead.country_code, pipeline: lead.pipeline_id }) || lead.owner_membership_id === c.access.membershipId;
  const stageName = (stageId: unknown) => lead.stages.find((s) => s.key === stageId)?.name;
  const extra = (lead.fields.extra ?? {}) as Record<string, unknown>;
  const wa = lead.phone ? `https://wa.me/${lead.phone}` : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 900 }}>
      <a href={`/leads?pipeline=${lead.pipeline_key}`} className="muted" style={{ textDecoration: "none" }}>← {lead.pipeline_name}</a>

      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>{lead.name || (lead.phone ? `+${lead.phone}` : lead.email || (lead.whatsapp_username ? `@${lead.whatsapp_username}` : "WhatsApp user"))}</h1>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {lead.phone ? <a className="btn" href={`tel:+${lead.phone}`}>Call +{lead.phone}</a> : null}
          {chat ? <a className="btn primary" href={`/inbox/${chat}`}>WhatsApp chat</a>
            : (lead.phone || lead.whatsapp_user_id) && numbers.length && allowedForLead(c, "messages.send", lead) && !c.readOnly ? (
              <form action={openLeadChatAction.bind(null, lead.id, numbers[0]!.id)}><button className="btn primary" type="submit">Start WhatsApp chat</button></form>
            ) : wa ? <a className="btn" href={wa} target="_blank" rel="noopener">WhatsApp</a> : null}
          {lead.email ? <a className="btn" href={`mailto:${lead.email}`}>{lead.email}</a> : null}
          {lead.whatsapp_username ? <span className="btn" aria-label="WhatsApp username">@{lead.whatsapp_username}</span> : null}
        </div>
        <div className="muted" style={{ fontSize: 14 }}>
          {lead.country_code} · with {lead.owner_name ?? "nobody yet"}{lead.source_name ? ` · from ${lead.source_name}` : ""} · since {when(lead.created_at)}
          {kivAt ? <b style={{ marginLeft: 8, padding: "2px 8px", borderRadius: 999, background: "var(--hero)", color: "var(--text)" }} title="No reply to Mika's first message and two reminders">KIV since {when(kivAt)}</b> : null}
        </div>
        {followupLine ? <div className={followup?.status === "failed" ? "error" : "muted"} style={{ fontSize: 13 }}>{followupLine}</div> : null}
        <StagePicker leadId={lead.id} current={lead.stage_key} stages={lead.stages} disabled={!mayEdit} />
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
          {allowedForLead(c, "leads.reassign", lead) && !c.readOnly && lead.outcome === "open" ? <GiveLead leadId={lead.id} /> : null}
          {handoff ? <HandToBranch leadId={lead.id} branches={branches} minutes={handoff.minutes} current={unitName} /> : null}
        </div>
      </section>

      {mika.replies ? <MikaLeadCard leadId={lead.id} insight={insight} canRefresh={!c.readOnly} ready={mika.ready} /> : null}

      <section className="card">
        <h2 style={{ marginTop: 0, fontSize: 16 }}>Details</h2>
        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))" }}>
          {lead.field_defs.map((d) => (
            <FieldEditor key={d.key} leadId={lead.id} fieldKey={d.key} label={d.label} type={d.type}
              value={lead.fields[d.key] === undefined || lead.fields[d.key] === null ? "" : String(lead.fields[d.key])} disabled={!mayEdit} />
          ))}
        </div>
        {Object.keys(extra).length ? (
          <>
            <h3 style={{ fontSize: 14, marginBottom: 6 }}>Also on the form</h3>
            <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "minmax(120px, max-content) 1fr", gap: "4px 12px", fontSize: 14 }}>
              {Object.entries(extra).map(([k, v]) => (
                <div key={k} style={{ display: "contents" }}><dt className="muted">{k.replace(/_/g, " ")}</dt><dd style={{ margin: 0, overflowWrap: "anywhere" }}>{String(v)}</dd></div>
              ))}
            </dl>
          </>
        ) : null}
      </section>

      {owners.length ? (
        <section className="card">
          <h2 style={{ marginTop: 0, fontSize: 16 }}>Who owned this lead</h2>
          <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6, fontSize: 14 }}>
            {owners.map((o, i) => (
              <li key={i}><b>{o.owner ?? "Nobody"}</b>{o.branch ? <> · {o.branch}</> : null}
                <span className="muted"> · {new Date(o.started_at).toLocaleString("en-MY", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kuala_Lumpur" })}
                {o.ended_at ? ` to ${new Date(o.ended_at).toLocaleString("en-MY", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kuala_Lumpur" })}` : " · now"}</span></li>
            ))}
          </ol>
        </section>
      ) : null}

      <section className="card">
        <h2 style={{ marginTop: 0, fontSize: 16 }}>Timeline</h2>
        {mayEdit ? (
          <form action={addNoteAction.bind(null, lead.id)} style={{ display: "flex", gap: 8, marginBottom: 12 }}>
            <input name="note" placeholder="Add a note" aria-label="Note" required
              style={{ flex: 1, minHeight: 44, padding: "0 12px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", color: "var(--text)" }} />
            <button className="btn primary" type="submit">Add</button>
          </form>
        ) : null}
        <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 }}>
          {lead.events.map((e, i) => (
            <li key={i} style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "0 10px" }}>
              <span style={{ width: 8, height: 8, borderRadius: 4, background: "var(--accent)", marginTop: 7 }} aria-hidden="true" />
              <div>
                <div style={{ fontSize: 14 }}>
                  <b>{KIND[e.kind] ?? e.kind}</b>
                  {e.kind === "stage" ? <> to {stageName(e.data.key) ?? String(e.data.key)}</> : null}
                  {e.kind === "field" ? <> {String(e.data.key).replace(/_/g, " ")}</> : null}
                  <span className="muted"> · {e.actor_name ?? (e.actor_type === "system" ? "System" : e.actor_type === "ai" ? "Mika" : "Someone")} · {when(e.at)}</span>
                </div>
                {e.kind === "note" ? <div style={{ whiteSpace: "pre-wrap" }}>{String(e.data.text ?? "")}</div> : null}
                {e.kind === "repeat_enquiry" ? <RepeatDetails data={e.data} /> : null}
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

/** What someone sent when they enquired again: their message and any answers, as sent. */
function RepeatDetails({ data }: { data: Record<string, unknown> }) {
  const f = (data.fields ?? {}) as Record<string, unknown>;
  const flat = { ...f, ...((f.extra ?? {}) as Record<string, unknown>) };
  delete (flat as Record<string, unknown>).extra;
  const entries = Object.entries(flat).filter(([, v]) => v !== null && v !== undefined && v !== "");
  if (!entries.length) return null;
  return (
    <div className="muted" style={{ fontSize: 14 }}>
      {entries.map(([k, v]) => <div key={k}><span>{k.replace(/_/g, " ")}:</span> <span style={{ color: "var(--text)" }}>{String(v)}</span></div>)}
    </div>
  );
}
