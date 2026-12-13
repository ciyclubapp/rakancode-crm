// The conversation list (server component): avatars, unread counts and coloured stage chips.
import type { ConversationRow } from "@rakancode/core";
import { initials, colours, listTime } from "@/lib/people";

/** How a contact is named: their lead, their WhatsApp profile name, their number, else their username. */
export function contactLabel(r: Pick<ConversationRow, "lead_name" | "contact_name" | "contact_phone" | "contact_username">): string {
  return r.lead_name || r.contact_name || (r.contact_phone ? `+${r.contact_phone}` : r.contact_username ? `@${r.contact_username}` : "WhatsApp user");
}

export function Avatar({ name, seed, size }: { name: string; seed: string; size?: "sm" | "lg" }) {
  return <span className={`av${size ? ` ${size}` : ""}`} style={colours(seed)} aria-hidden="true">{initials(name)}</span>;
}

export function StageChip({ name, outcome, position }: { name: string | null; outcome: string | null; position: number | null }) {
  if (!name) return null;
  const kind = outcome === "won" ? "won" : outcome === "lost" ? "lost" : position !== null && position <= 1 ? "new" : "open";
  return <span className={`chip ${kind}`}>{name}</span>;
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
  const unreadTotal = rows.reduce((n, r) => n + (r.unread ? 1 : 0), 0);
  return (
    <aside className="ibx-list" aria-label="Conversations">
      <div className="ibx-head">
        <h1 className="ibx-title">Inbox</h1>
        <form action="/inbox" role="search">
          {filter.mine ? <input type="hidden" name="mine" value="1" /> : null}
          {filter.unread ? <input type="hidden" name="unread" value="1" /> : null}
          <input className="ibx-search" name="q" defaultValue={filter.q} placeholder="Search name, number or @username" aria-label="Search conversations" />
        </form>
        <div className="ibx-filters">
          <a className="pill" href={link({ mine: false, unread: false })} aria-pressed={!filter.mine && !filter.unread}>All</a>
          <a className="pill" href={link({ mine: !filter.mine })} aria-pressed={filter.mine}>Mine</a>
          <a className="pill" href={link({ unread: !filter.unread })} aria-pressed={filter.unread}>Unread{unreadTotal && !filter.unread ? ` ${unreadTotal}` : ""}</a>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="ibx-note" style={{ padding: "1.2rem 1rem" }}>
          {filter.mine || filter.unread || filter.q ? "No conversations match." : "When someone messages your WhatsApp number, the conversation appears here."}
        </p>
      ) : null}
      <ul className="ibx-rows">
        {rows.map((r) => {
          const name = contactLabel(r);
          return (
            <li key={r.id}>
              <a href={`/inbox/${r.id}`} data-conversation={r.id} aria-current={r.id === current ? "page" : undefined} className={`ibx-row${r.unread ? " unread" : ""}`}>
                <Avatar name={name} seed={r.lead_id ?? r.id} />
                <span className="ibx-name">{name}</span>
                <span className="ibx-time">{listTime(r.last_message_at)}</span>
                <span className="ibx-preview">{r.last_preview}</span>
                {r.unread ? <span className="ibx-count" aria-label={`${r.unread} unread`}>{r.unread}</span> : <span />}
                <span className="ibx-tags">
                  <StageChip name={r.stage_name} outcome={r.stage_outcome} position={r.stage_position} />
                  {r.owner_name ? <span className="chip plain">{r.owner_name.split(" ")[0]}</span> : null}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
