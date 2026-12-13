"use client";
// Mika's view of a lead: score, summary and next step, with a button to read the lead again.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { refreshInsightAction } from "@/app/(app)/mika/actions";

export interface MikaInsightView { summary: string; next_step: string; score: "hot" | "warm" | "cold" | null; score_reason: string; updated_at: string; new_messages: number }

export function ScoreChip({ score, title }: { score: "hot" | "warm" | "cold" | null; title?: string }) {
  if (!score) return null;
  return <span className={`score ${score}`} title={title}>{score}</span>;
}

export function MikaLeadCard({ leadId, insight, canRefresh, ready, compact = false }:
  { leadId: string; insight: MikaInsightView | null; canRefresh: boolean; ready: boolean; compact?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const refresh = () => start(async () => {
    setMsg(null);
    const r = await refreshInsightAction(leadId);
    if (!r.ok) setMsg(r.message ?? "Mika couldn't read this lead just now.");
    else router.refresh();
  });
  const when = insight ? new Date(insight.updated_at).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : null;
  const label = pending ? "Mika is reading…" : insight ? "Update" : "Ask Mika to read this lead";

  return (
    <section className="mika-card" aria-label="Mika's summary">
      <h3>
        <span aria-hidden="true">✦</span> Mika
        <ScoreChip score={insight?.score ?? null} title={insight?.score_reason} />
        {insight && canRefresh ? (
          <button type="button" className="pill mika-btn" style={{ marginLeft: "auto", minHeight: "1.8rem" }} onClick={refresh} disabled={pending || !ready}>{label}</button>
        ) : null}
      </h3>
      {insight ? (
        <>
          <p>{insight.summary}</p>
          {insight.next_step ? <div className="mika-next"><strong>Next step:</strong> {insight.next_step}</div> : null}
          {!compact && insight.score_reason ? <p className="muted" style={{ fontSize: "0.82rem" }}>Why {insight.score}: {insight.score_reason}</p> : null}
          <p className="muted" style={{ fontSize: "0.78rem" }}>
            Read {when}{insight.new_messages ? ` · ${insight.new_messages} new message${insight.new_messages === 1 ? "" : "s"} since` : ""}
          </p>
        </>
      ) : canRefresh ? (
        <button type="button" className="pill mika-btn" style={{ alignSelf: "flex-start" }} onClick={refresh} disabled={pending || !ready}>{label}</button>
      ) : <p className="muted">Mika hasn't read this lead yet.</p>}
      {!ready && canRefresh ? <p className="muted" style={{ fontSize: "0.8rem" }}>Mika isn't switched on on this server yet.</p> : null}
      {msg ? <p className="error" role="alert" style={{ margin: 0, fontSize: "0.85rem" }}>{msg}</p> : null}
    </section>
  );
}
