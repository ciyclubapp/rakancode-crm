// Hand-offs (phase 5, decision 0010): chats Mika handed to a person, and leads passed to branches with their
// clock. People see hand-offs on leads they can see, plus the ones they were alerted about.
import { notFound } from "next/navigation";
import { withBrand, listHandoffs } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireContext, allowedAnywhere } from "@/lib/context";
import { Queue, type QueueItem } from "./Queue";

export default async function Handoffs({ searchParams }: { searchParams: Promise<{ show?: string; h?: string }> }) {
  const c = await requireContext();
  if (!c.menus.handoffs) notFound();
  const sp = await searchParams;
  const closed = sp.show === "closed";
  const rows = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => listHandoffs(tx, c.access, c.allCountries, closed ? "closed" : "open"));
  const items: QueueItem[] = rows.map((r) => ({
    id: r.id, kind: r.kind, status: r.status, reason: r.reason, createdAt: new Date(r.created_at).toISOString(), dueAt: r.due_at ? new Date(r.due_at).toISOString() : null,
    attempt: r.attempt, leadId: r.lead_id, leadName: r.lead_name, pipeline: r.pipeline, unitName: r.unit_name, takenBy: r.taken_by_name,
    conversationId: r.conversation_id, closedAt: r.closed_at ? new Date(r.closed_at).toISOString() : null, forNames: r.for_names ?? [],
  }));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 900 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 24 }}>Hand-offs</h1>
        <p className="muted" style={{ margin: "4px 0 0" }}>Leads waiting for a person: chats Mika handed over, and leads passed to a branch. Replying to the lead closes its hand-off.</p>
      </div>
      <nav style={{ display: "flex", gap: 8 }} aria-label="Hand-offs">
        <a className={`chip ${closed ? "plain" : "new"}`} href="/handoffs" aria-current={!closed ? "page" : undefined}>Open</a>
        <a className={`chip ${closed ? "new" : "plain"}`} href="/handoffs?show=closed" aria-current={closed ? "page" : undefined}>Closed (7 days)</a>
      </nav>
      <Queue items={items} closed={closed} highlight={sp.h ?? null} canGive={allowedAnywhere(c, "leads.reassign") && !c.readOnly} />
    </div>
  );
}
