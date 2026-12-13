"use client";
import { useState, useTransition } from "react";
import type { InsightAnswer } from "@rakancode/core";
import { askInsightsAction } from "../mika/actions";

const EXAMPLES = [
  "How many leads came in this month by source?",
  "Which stage are our open leads in?",
  "Leads per week over the last 90 days",
  "Win rate by owner this year",
  "How many hot, warm and cold leads do we have?",
];

const PERIOD: Record<string, string> = { today: "today", "7d": "last 7 days", "30d": "last 30 days", "90d": "last 90 days", this_month: "this month", last_month: "last month", this_year: "this year", all: "all time" };

function Chart({ r }: { r: InsightAnswer }) {
  const pct = r.plan.metric === "win_rate";
  const fmt = (v: number | null) => (v === null ? "–" : pct ? `${v}%` : v.toLocaleString("en-MY"));
  if (r.chart === "none") return <div style={{ fontSize: 40, fontWeight: 800 }}>{fmt(r.total)}</div>;
  const max = Math.max(1, ...r.rows.map((x) => x.value ?? 0));
  if (r.chart === "line" && r.rows.length > 1) {
    const w = 640, h = 180, pad = 24;
    const pts = r.rows.map((x, i) => [pad + (i * (w - pad * 2)) / (r.rows.length - 1), h - pad - ((x.value ?? 0) / max) * (h - pad * 2)] as const);
    return (
      <figure style={{ margin: 0 }}>
        <svg viewBox={`0 0 ${w} ${h}`} width="100%" role="img" aria-label={`${r.plan.title}: ${r.rows.map((x) => `${x.label} ${fmt(x.value)}`).join(", ")}`}>
          <line x1={pad} y1={h - pad} x2={w - pad} y2={h - pad} stroke="var(--line)" />
          <polyline fill="none" stroke="var(--accent)" strokeWidth="2.5" points={pts.map((p) => p.join(",")).join(" ")} />
          {pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="3.5" fill="var(--accent)"><title>{`${r.rows[i]!.label}: ${fmt(r.rows[i]!.value)}`}</title></circle>)}
          <text x={pad} y={h - 6} fontSize="11" fill="var(--muted)">{r.rows[0]!.label}</text>
          <text x={w - pad} y={h - 6} fontSize="11" fill="var(--muted)" textAnchor="end">{r.rows.at(-1)!.label}</text>
          <text x={pad} y={14} fontSize="11" fill="var(--muted)">{fmt(max)}</text>
        </svg>
      </figure>
    );
  }
  return (
    <div className="ins-bars" role="list">
      {r.rows.map((x) => (
        <div key={x.label} className="ins-bar" role="listitem">
          <span className="lbl" title={x.label}>{x.label}</span>
          <span className="track" aria-hidden="true"><span className="fill" style={{ display: "block", width: `${((x.value ?? 0) / max) * 100}%` }} /></span>
          <span className="val">{fmt(x.value)}</span>
        </div>
      ))}
    </div>
  );
}

export function Ask({ ready }: { ready: boolean }) {
  const [q, setQ] = useState("");
  const [answers, setAnswers] = useState<InsightAnswer[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ask = (question: string) => start(async () => {
    if (!question.trim()) return;
    setMsg(null);
    const r = await askInsightsAction(question);
    if (r.ok) { setAnswers((a) => [r.result, ...a].slice(0, 10)); setQ(""); } else setMsg(r.message);
  });
  return (
    <>
      <form className="card" onSubmit={(e) => { e.preventDefault(); ask(q); }} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="compose-row">
          <input aria-label="Your question" value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} placeholder="e.g. How many leads came in this month by source?"
            style={{ flex: 1, minHeight: "2.6rem", padding: "0 0.8rem", border: "1px solid var(--line)", borderRadius: "0.6rem", background: "var(--panel)", color: "var(--text)", font: "inherit" }} />
          <button className="btn primary" type="submit" disabled={pending || !ready || !q.trim()}>{pending ? "Mika is counting…" : "Ask"}</button>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {EXAMPLES.map((e) => <button key={e} type="button" className="pill" onClick={() => { setQ(e); ask(e); }} disabled={pending || !ready}>{e}</button>)}
        </div>
        {!ready ? <p className="muted" style={{ margin: 0 }}>Mika isn't switched on on this server yet (the AI key hasn't been added).</p> : null}
        {msg ? <p className="error" role="alert" style={{ margin: 0 }}>{msg}</p> : null}
      </form>
      {answers.map((r, i) => (
        <section key={i} className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }} aria-label={r.plan.title}>
          <div className="muted" style={{ fontSize: 13 }}>“{r.question}”</div>
          <h2 style={{ margin: 0, fontSize: 17 }}>{r.plan.title}</h2>
          {r.answer ? <p style={{ margin: 0 }}>{r.answer}</p> : null}
          <Chart r={r} />
          <div className="muted" style={{ fontSize: 12 }}>
            Leads that arrived {PERIOD[r.plan.period] ?? r.plan.period}{r.plan.pipeline ? ` · pipeline ${r.plan.pipeline}` : ""}{r.plan.country ? ` · ${r.plan.country}` : ""}{r.plan.source ? ` · from ${r.plan.source}` : ""} · only leads you can see
          </div>
        </section>
      ))}
    </>
  );
}
