// Inbox: every WhatsApp conversation this person may see, newest first.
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
    <div style={{ maxWidth: 640 }}>
      <h1 style={{ marginTop: 0, fontSize: 22 }}>Inbox</h1>
      <Refresh />
      <ConversationList rows={rows} filter={filter} />
    </div>
  );
}
