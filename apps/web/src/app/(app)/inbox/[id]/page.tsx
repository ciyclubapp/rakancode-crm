// One WhatsApp conversation: the messages, the lead it belongs to, and the composer.
// Wide screens show the list beside it; phones show the thread alone with a back link.
import { notFound } from "next/navigation";
import { withBrand, listConversations, openConversation, listNumbers, type MetaTemplate } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireContext, allowed } from "@/lib/context";
import { whatsappApi } from "@/lib/whatsapp";
import { ConversationList, contactLabel } from "../ConversationList";
import { Refresh } from "../Refresh";
import { Composer } from "./Composer";

const TICKS: Record<string, string> = { sending: "Sending…", sent: "✓ Sent", delivered: "✓✓ Delivered", read: "✓✓ Read", failed: "Not sent" };

function when(iso: string): string {
  return new Intl.DateTimeFormat("en-MY", { timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

export default async function Thread({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const c = await requireContext();
  const db = database();
  const data = await withBrand(db, { brandId: c.brand.id, userId: c.user.id }, async (tx) => {
    const t = await openConversation(tx, c.access, c.allCountries, id);
    if (!t) return null;
    const rows = await listConversations(tx, c.access, c.allCountries);
    const number = (await listNumbers(tx, c.brand.id)).find((n) => n.id === t.conversation.channel_account_id);
    return { ...t, rows, number };
  });
  if (!data) notFound();
  const { conversation: conv, messages, windowOpen, rows, number } = data;

  // Approved templates come from Meta each time (they change rarely; a failure just hides the picker).
  let templates: MetaTemplate[] = [];
  let templateError: string | null = null;
  const api = whatsappApi();
  if (api && number) {
    try { templates = await api.listTemplates(number.waba_id); } catch (e) { templateError = e instanceof Error ? e.message : "Couldn't load templates"; }
  }
  const maySend = allowed(c, "messages.send") && !c.readOnly && number?.status === "active";
  const title = contactLabel(conv);
  const handle = [conv.contact_phone ? `+${conv.contact_phone}` : null, conv.contact_username ? `@${conv.contact_username}` : null].filter(Boolean).join(" · ") || "number hidden";

  return (
    <div className="inbox-split">
      <Refresh />
      <aside className="inbox-list"><ConversationList rows={rows} current={conv.id} filter={{ mine: false, unread: false, q: "" }} /></aside>
      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
        <a href="/inbox" className="muted inbox-back" style={{ textDecoration: "none" }}>← Inbox</a>
        <header style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "baseline" }}>
          <h1 style={{ margin: 0, fontSize: 20 }}>{title}</h1>
          <span className="muted" style={{ fontSize: 14 }}>{handle} · on {conv.number_name}</span>
          {conv.lead_id ? <a href={`/leads/${conv.lead_id}`} style={{ fontSize: 14 }}>Open lead{conv.stage_name ? ` (${conv.stage_name})` : ""}</a> : null}
        </header>
        <ol aria-label="Messages" style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          {messages.length === 0 ? <li className="muted">No messages yet. Start with an approved template.</li> : null}
          {messages.map((m) => (
            <li key={m.id} data-direction={m.direction} style={{ alignSelf: m.direction === "out" ? "flex-end" : "flex-start", maxWidth: "min(85%, 520px)" }}>
              <div style={{ padding: "8px 12px", borderRadius: 12, whiteSpace: "pre-wrap", overflowWrap: "anywhere",
                background: m.direction === "out" ? "var(--accent)" : "var(--panel)", color: m.direction === "out" ? "#fff" : "var(--text)", border: "1px solid var(--line)" }}>
                {m.template_name ? <div style={{ fontSize: 12, opacity: 0.85 }}>Template: {m.template_name}</div> : null}
                {m.body || <em>{m.type}</em>}
              </div>
              <div className="muted" style={{ fontSize: 12, textAlign: m.direction === "out" ? "right" : "left", marginTop: 2 }}>
                {when(m.created_at)}{m.direction === "out" ? ` · ${m.sender ?? "System"} · ${TICKS[m.status] ?? m.status}` : ""}
                {m.status === "failed" && m.error ? <span role="note" style={{ display: "block", color: "var(--danger, #c0392b)" }}>{m.error}</span> : null}
              </div>
            </li>
          ))}
        </ol>
        {maySend ? (
          <Composer conversationId={conv.id} windowOpen={windowOpen} templates={templates} templateError={templateError} serverReady={!!api} />
        ) : (
          <p className="muted" style={{ margin: 0 }}>{number?.status !== "active" ? "This WhatsApp number is paused." : c.readOnly ? "This brand is read-only." : "You can read this conversation but not send messages."}</p>
        )}
      </section>
    </div>
  );
}
