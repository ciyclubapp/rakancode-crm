// Branch league and lead protection (phase 5, decision 0011). For people with "Team and branch reports".
import { notFound } from "next/navigation";
import { withBrand, leagueTable, latestLeagueInsight, handedOverLeads, protectionWarnings, type LeagueDays } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireContext, allowed } from "@/lib/context";
import { CopyWinner } from "./CopyWinner";

const th: React.CSSProperties = { textAlign: "left", padding: "8px 10px", fontSize: 13, color: "var(--muted)", fontWeight: 600, borderBottom: "1px solid var(--line)", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "10px", borderBottom: "1px solid var(--line)", fontSize: 14, whiteSpace: "nowrap" };
const mins = (m: number | null) => (m === null ? "–" : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.round(m / 1440)} d`);
const pct = (p: number | null) => (p === null ? "–" : `${p}%`);
const when = (t: string | null) => (t ? new Date(t).toLocaleString("en-MY", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kuala_Lumpur" }) : "–");
const WARN: Record<string, string> = { contact_shared: "Contact details sent", closed_without_reply: "Closed with no reply here", silent: "Silent after hand-over" };

export default async function League({ searchParams }: { searchParams: Promise<{ tab?: string; days?: string; country?: string }> }) {
  const c = await requireContext();
  if (!c.menus.league) notFound();
  const sp = await searchParams;
  if (!allowed(c, "reports.team")) {
    return <div className="card"><h1 style={{ marginTop: 0, fontSize: 22 }}>Branch league</h1><p className="muted" style={{ margin: 0 }}>This needs the "Team and branch reports" permission.</p></div>;
  }
  const days = ([7, 30, 90].includes(Number(sp.days)) ? Number(sp.days) : 30) as LeagueDays;
  const country = c.countries.includes(sp.country ?? "") ? sp.country! : c.countries[0] ?? "MY";
  const tab = sp.tab === "protection" ? "protection" : "league";
  const link = (o: Partial<{ tab: string; days: number; country: string }>) => `/league?${new URLSearchParams({ tab: o.tab ?? tab, days: String(o.days ?? days), country: o.country ?? country })}`;
  type Data = { kind: "league"; table: Awaited<ReturnType<typeof leagueTable>>; insight: Awaited<ReturnType<typeof latestLeagueInsight>> }
    | { kind: "protection"; handed: Awaited<ReturnType<typeof handedOverLeads>>; warnings: Awaited<ReturnType<typeof protectionWarnings>> };
  const data: Data = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, async (tx): Promise<Data> => tab === "league"
    ? { kind: "league", table: await leagueTable(tx, c.access, c.allCountries, country, days), insight: await latestLeagueInsight(tx, c.access, c.allCountries, country) }
    : { kind: "protection", handed: await handedOverLeads(tx, c.access, c.allCountries, country, days), warnings: await protectionWarnings(tx, c.access, c.allCountries, country, days) });
  const insightsOn = c.packageFeatures.includes("insights");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 1000 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 24 }}>Branch league</h1>
        <p className="muted" style={{ margin: "4px 0 0" }}>How branches compare on reply speed, follow-up and results, and whether handed-over leads stay looked after.</p>
      </div>
      <nav style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <a className={`chip ${tab === "league" ? "new" : "plain"}`} href={link({ tab: "league" })}>League</a>
        <a className={`chip ${tab === "protection" ? "new" : "plain"}`} href={link({ tab: "protection" })}>Lead protection</a>
        <span className="muted" style={{ marginLeft: 8, fontSize: 13 }}>Period:</span>
        {[7, 30, 90].map((d) => <a key={d} className={`chip ${d === days ? "new" : "plain"}`} href={link({ days: d })}>{d} days</a>)}
        {c.countries.length > 1 ? c.countries.map((k) => <a key={k} className={`chip ${k === country ? "new" : "plain"}`} href={link({ country: k })}>{k}</a>) : null}
      </nav>

      {data.kind === "league" ? (
        <>
          <section className="card" style={{ overflowX: "auto", padding: 0 }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr>
                <th style={th}>#</th><th style={th}>Branch</th><th style={th}>Leads</th><th style={th}>Reply speed</th>
                <th style={th} title="A person's message or a stage change within 24 hours">Followed up</th><th style={th} title="Branch hand-offs taken before the clock ran out">Taken in time</th>
                <th style={th}>Won / lost</th><th style={th}>Score</th>
              </tr></thead>
              <tbody>
                {data.table.length === 0 ? <tr><td style={td} colSpan={8} className="muted">No open branches in this country yet.</td></tr> : data.table.map((r) => (
                  <tr key={r.unit_id}>
                    <td style={td}>{r.rank === 1 ? "🏆" : r.rank ?? "–"}</td>
                    <td style={{ ...td, fontWeight: 600 }}>{r.name}{r.town ? <span className="muted" style={{ fontWeight: 400 }}> · {r.town}</span> : null}</td>
                    <td style={td}>{r.leads}</td>
                    <td style={td}>{mins(r.median_reply_min)}</td>
                    <td style={td}>{pct(r.followed_pct)}</td>
                    <td style={td}>{pct(r.in_time_pct)}</td>
                    <td style={td}>{r.won} / {r.lost}{r.conversion_pct !== null ? <span className="muted"> ({r.conversion_pct}%)</span> : null}</td>
                    <td style={{ ...td, fontWeight: 700 }}>{r.score ?? "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>Score: 40% followed up, 30% reply speed (15 minutes or less is full marks), 30% won ÷ closed. Mika's own replies don't count as the branch's.</p>

          <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 17 }}>Copy the winner</h2>
            <p className="muted" style={{ margin: 0, fontSize: 14 }}>Mika reads recent chats from the top branches and the others, and writes what the top ones do differently, replies the others can reuse, and tips for each branch. Uses one Mika Insights question.</p>
            {insightsOn ? <CopyWinner country={country} days={days} disabled={c.readOnly} /> : <p className="muted" style={{ margin: 0 }}>Comes with Mika Insights.</p>}
            {data.insight ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <p className="muted" style={{ margin: 0, fontSize: 13 }}>From {when(data.insight.created_at)} · last {data.insight.days} days · top: {data.insight.top.join(", ")}</p>
                {data.insight.differences.length ? <div><b>What the best branches do differently</b><ul style={{ margin: "6px 0 0" }}>{data.insight.differences.map((d, i) => <li key={i}>{d}</li>)}</ul></div> : null}
                {data.insight.replies.length ? <div><b>Replies to reuse</b><ul style={{ margin: "6px 0 0" }}>{data.insight.replies.map((r, i) => <li key={i}><span className="muted">{r.situation}: </span>“{r.text}”</li>)}</ul></div> : null}
                {data.insight.coaching.length ? <div><b>Tips per branch</b><ul style={{ margin: "6px 0 0" }}>{data.insight.coaching.map((r, i) => <li key={i}><b>{r.branch}:</b> {r.tips.join(" · ")}</li>)}</ul></div> : null}
              </div>
            ) : null}
          </section>
        </>
      ) : (
        <>
          <section className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <h2 style={{ margin: 0, fontSize: 17 }}>Warnings</h2>
            <p className="muted" style={{ margin: 0, fontSize: 14 }}>Signs a lead may have been taken off the platform: staff sending a personal number, WhatsApp link, email or bank details; a lead closed at a branch with no message from the branch here; a lead with a branch for 7 days or more with nothing from them.</p>
            {data.warnings.length === 0 ? <p className="muted" style={{ margin: 0 }}>No warnings in this period.</p> : (
              <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
                {data.warnings.map((w, i) => (
                  <li key={i} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "baseline", borderTop: i ? "1px solid var(--line)" : undefined, paddingTop: i ? 8 : 0 }}>
                    <span className="chip warn">{WARN[w.kind]}</span>
                    <a href={`/leads/${w.lead_id}`} style={{ fontWeight: 600 }}>{w.lead_name}</a>
                    <span className="muted">{w.branch ?? "HQ"}{w.who ? ` · ${w.who}` : ""} · {when(w.at)}</span>
                    <span style={{ flexBasis: "100%", fontSize: 14 }}>{w.detail}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="card" style={{ overflowX: "auto", padding: 0 }}>
            <h2 style={{ margin: 0, fontSize: 17, padding: "14px 14px 4px" }}>Leads handed to branches</h2>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr><th style={th}>Lead</th><th style={th}>Branch</th><th style={th}>Handed</th><th style={th}>Taken by</th><th style={th}>First reply</th><th style={th}>Followed up</th></tr></thead>
              <tbody>
                {data.handed.length === 0 ? <tr><td style={td} colSpan={6} className="muted">No leads handed to branches in this period.</td></tr> : data.handed.map((h) => (
                  <tr key={h.handoff_id}>
                    <td style={td}><a href={`/leads/${h.lead_id}`}>{h.lead_name}</a></td>
                    <td style={td}>{h.branch}</td>
                    <td style={td}>{when(h.handed_at)}</td>
                    <td style={td}>{h.taken_by ?? "–"}</td>
                    <td style={td}>{when(h.first_reply_at)}</td>
                    <td style={td}>{h.state === "followed" ? <span className="chip won">Yes</span> : h.state === "not_followed" ? <span className="chip warn">No</span> : <span className="chip plain">Waiting</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>Who owned each lead, and at which branch, is kept on the lead's page under "Who owned this lead".</p>
        </>
      )}
    </div>
  );
}
