// Inbox: every WhatsApp conversation this person may see, newest first. On wide screens an empty thread
// area invites them to choose one; on phones the list is the whole screen.
import { withBrand, listConversations } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireContext } from "@/lib/context";
import { ConversationList } from "./ConversationList";
import { Refresh } from "./Refresh";

export default async function Inbox({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const filter = { mine: sp.mine === "1", unread: sp.unread === "1", q: (sp.q ?? "").slice(0, 100) };
  const c = await requireContext();
  const rows = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id },
    (tx) => listConversations(tx, c.access, c.allCountries, { mine: filter.mine, unread: filter.unread, search: filter.q }));
  return (
    <div className="ibx" data-view="list">
      <Refresh />
      <ConversationList rows={rows} filter={filter} />
      <section className="ibx-thread">
        <div className="ibx-empty">
          <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 4h16v12H8l-4 4z" /><path d="M8 9h8M8 12h5" /></svg>
          <h2>Choose a conversation</h2>
          <p className="ibx-note">Replies, templates and the lead's details all live here.</p>
        </div>
      </section>
    </div>
  );
}
