"use client";
// The hand-off queue: waiting first (oldest first), with how long each has waited, the branch clock, and
// Take it / Done. The page refreshes itself every 30 seconds so new hand-offs and moved leads show up.
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { takeHandoffAction, doneHandoffAction } from "./actions";
import { GiveLead } from "./GiveLead";

export interface QueueItem {
  id: string; kind: "mika" | "branch"; status: string; reason: string; createdAt: string; dueAt: string | null; attempt: number;
  leadId: string; leadName: string; pipeline: string; unitName: string | null; takenBy: string | null; conversationId: string | null; closedAt: string | null; forNames: string[];
}

function ago(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h} h ${m % 60} min` : `${Math.floor(h / 24)} d ${h % 24} h`;
}

const STATUS: Record<string, string> = { waiting: "Waiting", taken: "Taken", done: "Done", expired: "Moved on", cancelled: "Cancelled" };

export function Queue({ items, closed, highlight, canGive }: { items: QueueItem[]; closed: boolean; highlight: string | null; canGive: boolean }) {
  const router = useRouter();
  const [now, setNow] = useState(() => Date.now());
  const [msg, setMsg] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    const r = closed ? null : setInterval(() => router.refresh(), 30000);
    return () => { clearInterval(t); if (r) clearInterval(r); };
  }, [router, closed]);
  const act = (id: string, f: (id: string) => Promise<{ ok: boolean; message?: string }>) => start(async () => {
    const r = await f(id);
    setMsg((m) => ({ ...m, [id]: r.ok ? "" : r.message ?? "Couldn't do that." }));
    router.refresh();
  });
  if (!items.length) return <p className="muted">{closed ? "Nothing closed in the last 7 days." : "Nothing waiting. Hand-offs from Mika and leads passed to branches show up here."}</p>;
  return (
    <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 }}>
      {items.map((h) => {
        const left = h.dueAt ? new Date(h.dueAt).getTime() - now : null;
        const late = left !== null && left <= 0;
        return (
          <li key={h.id} className="card" style={{ padding: "0.85rem 1rem", display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", outline: h.id === highlight ? "2px solid var(--accent)" : undefined }}>
            <div style={{ flex: "1 1 260px", minWidth: 0 }}>
              <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                <a href={`/leads/${h.leadId}`} style={{ fontWeight: 600 }}>{h.leadName}</a>
                <span className={`chip ${h.kind === "mika" ? "new" : "plain"}`}>{h.kind === "mika" ? "From Mika" : `To ${h.unitName}`}</span>
                <span className={`chip ${h.status === "waiting" ? "warn" : "plain"}`}>{STATUS[h.status] ?? h.status}</span>
                {h.attempt > 1 ? <span className="chip plain">Branch {h.attempt}</span> : null}
              </div>
              <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                {h.pipeline}{h.reason ? ` · ${h.reason}` : ""}
              </div>
              <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
                {closed ? `${STATUS[h.status]} ${h.closedAt ? ago(now - new Date(h.closedAt).getTime()) + " ago" : ""}${h.takenBy ? ` · ${h.takenBy}` : ""}`
                  : h.status === "taken" ? `Taken by ${h.takenBy ?? "someone"} · waiting ${ago(now - new Date(h.createdAt).getTime())}`
                  : h.kind === "branch" && left !== null ? (h.forNames.length && h.forNames.length <= 3 ? `For ${h.forNames.join(", ")} · ` : "") + (late ? "Time's up: moving to the next branch" : `${ago(left)} left for the branch to take it`)
                  : `Waiting${h.forNames.length && h.forNames.length <= 3 ? ` for ${h.forNames.join(", ")}` : ""} · ${ago(now - new Date(h.createdAt).getTime())}`}
              </div>
              {msg[h.id] ? <p className="error" role="alert" style={{ margin: "4px 0 0", fontSize: 13 }}>{msg[h.id]}</p> : null}
            </div>
            {!closed ? (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {h.conversationId ? <a className="btn" href={`/inbox/${h.conversationId}`}>Open chat</a> : null}
                {h.status === "waiting" ? <button className="btn primary" disabled={pending} onClick={() => act(h.id, takeHandoffAction)}>Take it</button> : null}
                <button className="btn" disabled={pending} onClick={() => act(h.id, doneHandoffAction)}>Done</button>
                {canGive ? <GiveLead leadId={h.leadId} compact /> : null}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
