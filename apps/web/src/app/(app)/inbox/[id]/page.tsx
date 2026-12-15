// One WhatsApp conversation, full height: the list on the left, the chat in the middle and the lead's
// details on the right (a sheet on smaller screens). Phones show the chat alone with a back button.
import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import { withBrand, listConversations, openConversation, listNumbers, getLead, getLeadInsight, type MetaTemplate } from "@rakancode/core";
import { MikaLeadCard } from "@/components/MikaLeadCard";
import { MikaChatSwitch } from "@/components/MikaChatSwitch";
import { mikaStatus } from "@/lib/ai";
import { database } from "@/lib/db";
import { requireContext, allowed, allowedForLead, allowedAnywhere } from "@/lib/context";
import { whatsappApiFor } from "@/lib/whatsapp";
import { dayLabel, timeLabel } from "@/lib/people";
import { ConversationList, contactLabel, Avatar, StageChip } from "../ConversationList";
import { Refresh } from "../Refresh";
import { PanelToggle, PanelClose } from "../PanelToggle";
import { Wall } from "../Wall";
import { Composer } from "./Composer";
import { gatewayApi } from "@/lib/gateway";
import { StagePicker } from "../../leads/[id]/LeadControls";

const TICKS: Record<string, string> = { sending: "🕓", sent: "✓", delivered: "✓✓", read: "✓✓", failed: "!" };
const TICK_LABEL: Record<string, string> = { sending: "Sending", sent: "Sent", delivered: "Delivered", read: "Read", failed: "Not sent" };
const KIND: Record<string, string> = {
  arrived: "Arrived", repeat_enquiry: "Enquired again", stage: "Moved", owner: "Handed to", note: "Note", field: "Updated", outcome: "Closed",
};

export default async function Thread({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const c = await requireContext();
  const data = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, async (tx) => {
    const t = await openConversation(tx, c.access, c.allCountries, id);
    if (!t) return null;
    const rows = await listConversations(tx, c.access, c.allCountries);
    const number = (await listNumbers(tx, c.brand.id)).find((n) => n.id === t.conversation.channel_account_id);
    const lead = t.conversation.lead_id ? await getLead(tx, c.access, c.allCountries, t.conversation.lead_id, allowed(c, "prices.see")) : null;
    const insight = lead ? await getLeadInsight(tx, c.brand.id, lead.id) : null;
    return { ...t, rows, number, lead, insight };
  });
  if (!data) notFound();
  const { conversation: conv, messages, windowOpen, rows, number, lead, insight, mika: autopilot } = data;
  const mika = mikaStatus(c.packageFeatures);

  let templates: MetaTemplate[] = [];
  let templateError: string | null = null;
  const linked = number?.kind === "whatsapp_linked";
  const api = linked ? null : await whatsappApiFor(c.brand.id, number?.waba_id ?? null);
  const gateway = linked ? gatewayApi() : null;
  if (api && number?.waba_id && !linked) {
    try { templates = await api.listTemplates(number.waba_id); } catch (e) { templateError = e instanceof Error ? e.message : "Couldn't load templates"; }
  }
  // Sales and everyone else who may write to leads, at any level (whole brand, country, pipeline or branch).
  const maySend = (lead ? allowedForLead(c, "messages.send", lead) : allowedAnywhere(c, "messages.send")) && !c.readOnly && number?.status === "active";
  const mayEdit = lead ? (allowedForLead(c, "leads.edit", lead) || lead.owner_membership_id === c.access.membershipId) && !c.readOnly : false;
  const title = contactLabel(conv);
  const handle = [conv.contact_phone ? `+${conv.contact_phone}` : null, conv.contact_username ? `@${conv.contact_username}` : null].filter(Boolean).join(" · ") || "number hidden";
  const seed = conv.lead_id ?? conv.id;
  const details = lead ? lead.field_defs.filter((d) => lead.fields[d.key] !== undefined && lead.fields[d.key] !== null && lead.fields[d.key] !== "").slice(0, 5) : [];

  const panel = (await cookies()).get("rc_panel")?.value === "closed" ? "closed" : "open";
  let lastDay = "";
  return (
    <div className="ibx" data-view="thread" data-panel={lead ? panel : "closed"}>
      <Refresh />
      <ConversationList rows={rows} current={conv.id} filter={{ mine: false, unread: false, q: "" }} />
      <section className="ibx-thread" aria-label={`Conversation with ${title}`}>
        <header className="ibx-bar">
          <a href="/inbox" className="icon-btn ibx-back" aria-label="Back to inbox">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
          </a>
          <Avatar name={title} seed={seed} size="sm" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title}</h1>
            <div className="ibx-sub" style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}>
              <span>{handle}{linked ? <span className="chip plain" title="This number is linked by QR (unofficial method)" style={{ marginLeft: 6 }}>Linked by QR</span> : null}{linked && number?.link_state !== "connected" ? <span className="chip warn" style={{ marginLeft: 6 }}>Not connected</span> : null}
                {(autopilot.mode === "on" || (autopilot.mode === null && autopilot.autopilot)) ? (autopilot.handoff_at
                  ? <span className="chip warn" title={autopilot.handoff_reason ?? ""} style={{ marginLeft: 6 }}>Mika handed over: reply to the lead</span>
                  : <span className="chip new" style={{ marginLeft: 6 }}>Mika autopilot</span>) : autopilot.mode === "off" ? <span className="chip plain" style={{ marginLeft: 6 }}>Mika stopped</span> : null}</span>
              <StageChip name={conv.stage_name} outcome={conv.stage_outcome} position={conv.stage_position} />
            </div>
          </div>
          {lead ? <PanelToggle initial={panel} /> : null}
        </header>
        <Wall count={messages.length}>
          {messages.length === 0 ? <div className="day">No messages yet. Start with an approved template.</div> : null}
          {messages.map((m) => {
            const day = dayLabel(m.created_at);
            const sep = day !== lastDay ? <div className="day" key={`d-${m.id}`}>{day}</div> : null;
            lastDay = day;
            const failed = m.status === "failed";
            return [sep, (
              <div key={m.id} data-direction={m.direction} className={`bubble ${m.direction}${failed ? " failed" : ""}`}>
                {m.template_name ? <span className="b-tag">Template · {m.template_name}</span> : null}
                {m.body || <em>{m.type}</em>}
                <span className="b-meta">
                  {timeLabel(m.created_at)}
                  {m.direction === "out" ? <> · {m.sender ?? "System"} · <span aria-label={TICK_LABEL[m.status] ?? m.status} title={TICK_LABEL[m.status]}
                    style={m.status === "read" ? { color: "#7DD3FC", fontWeight: 700 } : undefined}>{TICKS[m.status] ?? m.status}</span> <span className="sr-only">{TICK_LABEL[m.status]}</span></> : null}
                </span>
                {failed && m.error ? <span className="b-err" role="note">Not sent: {m.error}</span> : null}
              </div>
            )];
          })}
        </Wall>
        {maySend ? (
          <Composer conversationId={conv.id} windowOpen={windowOpen} templates={templates} templateError={templateError} serverReady={linked ? !!gateway : !!api} mika={mika.replies} mikaReady={mika.ready} linked={linked} />
        ) : (
          <div className="ibx-compose"><p className="ibx-note">{number?.status !== "active" ? "This WhatsApp number is paused." : c.readOnly ? "This brand is read-only." : "You can read this conversation but not send messages."}</p></div>
        )}
      </section>
      {lead ? (
        <aside className="ibx-panel" aria-label="Lead details">
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "-0.8rem", minHeight: 0 }}><PanelClose /></div>
          <div style={{ textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: "0.35rem" }}>
            <Avatar name={title} seed={seed} size="lg" />
            <strong style={{ fontSize: "1.05rem" }}>{lead.name || title}</strong>
            <span className="ibx-sub">{[lead.source_name ? `from ${lead.source_name}` : null, lead.country_code].filter(Boolean).join(" · ")}</span>
          </div>
          <StagePicker leadId={lead.id} current={lead.stage_key} stages={lead.stages} disabled={!mayEdit} />
          {mika.replies ? <MikaLeadCard leadId={lead.id} insight={insight} canRefresh={!c.readOnly} ready={mika.ready} compact /> : null}
          {mika.replies ? <MikaChatSwitch conversationId={conv.id} mode={autopilot.mode} resumeHours={autopilot.resume_hours} numberOn={autopilot.autopilot}
            handoff={autopilot.handoff_at ? autopilot.handoff_reason ?? "" : null} canChange={maySend} /> : null}
          <div><div className="panel-label">Owner</div><div className="panel-value">{lead.owner_name ?? "Nobody yet"}</div></div>
          {lead.phone ? <div><div className="panel-label">Phone</div><div className="panel-value"><a href={`tel:+${lead.phone}`}>+{lead.phone}</a></div></div> : null}
          {lead.email ? <div><div className="panel-label">Email</div><div className="panel-value"><a href={`mailto:${lead.email}`}>{lead.email}</a></div></div> : null}
          {details.map((d) => <div key={d.key}><div className="panel-label">{d.label}</div><div className="panel-value">{String(lead.fields[d.key])}</div></div>)}
          {lead.events.length ? (
            <div><div className="panel-label">Timeline</div>
              <ul className="tl">{lead.events.slice(0, 4).map((e, i) => <li key={i}><span>{KIND[e.kind] ?? e.kind} · {dayLabel(e.at) === "Today" ? timeLabel(e.at) : dayLabel(e.at)}</span></li>)}</ul>
            </div>
          ) : null}
          <a href={`/leads/${lead.id}`} style={{ fontWeight: 600, marginTop: "auto" }}>Open full lead →</a>
        </aside>
      ) : null}
    </div>
  );
}
