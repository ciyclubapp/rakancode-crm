// The list of conversations (server component). Used alone on /inbox and beside the thread on wide screens.
import type { ConversationRow } from "@rakancode/core";

/** How a contact is named: their lead, their WhatsApp profile name, their number, else their username. */
export function contactLabel(r: Pick<ConversationRow, "lead_name" | "contact_name" | "contact_phone" | "contact_username">): string {
  return r.lead_name || r.contact_name || (r.contact_phone ? `+${r.contact_phone}` : r.contact_username ? `@${r.contact_username}` : "WhatsApp user");
}

function when(iso: string): string {
  const d = new Date(iso);
  const sameDay = new Date().toDateString() === d.toDateString();
  return new Intl.DateTimeFormat("en-MY", { timeZone: "Asia/Kuala_Lumpur", ...(sameDay ? { hour: "numeric", minute: "2-digit" } : { day: "numeric", month: "short" }) }).format(d);
}

export function ConversationList({ rows, current, filter }: { rows: ConversationRow[]; current?: string; filter: { mine: boolean; unread: boolean; q: string } }) {
  const link = (f: Partial<typeof filter>) => {
    const n = { ...filter, ...f };
    const s = new URLSearchParams();
    if (n.mine) s.set("mine", "1");
    if (n.unread) s.set("unread", "1");
    if (n.q) s.set("q", n.q);
    return `/inbox${s.size ? `?${s}` : ""}`;
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
      <form action="/inbox" style={{ display: "flex", gap: 6 }}>
        {filter.mine ? <input type="hidden" name="mine" value="1" /> : null}
        {filter.unread ? <input type="hidden" name="unread" value="1" /> : null}
        <input name="q" defaultValue={filter.q} placeholder="Search name, number or @username" aria-label="Search conversations"
          style={{ flex: 1, minWidth: 0, minHeight: 44, padding: "0 12px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", color: "var(--text)" }} />
      </form>
      <div style={{ display: "flex", gap: 6 }}>
        <a className={`btn${filter.mine ? " primary" : ""}`} href={link({ mine: !filter.mine })} aria-pressed={filter.mine}>Mine</a>
        <a className={`btn${filter.unread ? " primary" : ""}`} href={link({ unread: !filter.unread })} aria-pressed={filter.unread}>Unread</a>
      </div>
      {rows.length === 0 ? <p className="muted">No conversations{filter.mine || filter.unread || filter.q ? " match" : " yet. Messages to your WhatsApp number appear here"}.</p> : null}
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
        {rows.map((r) => (
          <li key={r.id}>
            <a href={`/inbox/${r.id}`} data-conversation={r.id} aria-current={r.id === current ? "page" : undefined}
              style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "2px 8px", padding: "10px 12px", borderRadius: 10, textDecoration: "none", color: "var(--text)",
                background: r.id === current ? "var(--soft, rgba(127,127,127,.14))" : "transparent", border: "1px solid var(--line)" }}>
              <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{contactLabel(r)}</strong>
              <span className="muted" style={{ fontSize: 12 }}>{when(r.last_message_at)}</span>
              <span className="muted" style={{ fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.last_preview}</span>
              {r.unread ? <span aria-label={`${r.unread} unread`} style={{ justifySelf: "end", minWidth: 22, height: 22, borderRadius: 11, background: "var(--accent)", color: "#fff", fontSize: 12, display: "grid", placeItems: "center", padding: "0 6px" }}>{r.unread}</span> : <span />}
              <span className="muted" style={{ fontSize: 12, gridColumn: "1 / -1" }}>{[r.stage_name, r.owner_name ? `with ${r.owner_name}` : null].filter(Boolean).join(" · ")}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
