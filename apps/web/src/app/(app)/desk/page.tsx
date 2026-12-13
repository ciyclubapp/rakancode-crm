import { withBrand, listLeads, buildBrief, type BriefSection } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireContext } from "@/lib/context";

export default async function Desk() {
  const c = await requireContext();
  const first = c.user.name.split(" ")[0];
  const mikaOn = c.packageFeatures.includes("ai_replies");
  const { leads, mine, brief } = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, async (tx) => ({
    leads: await listLeads(tx, c.access, c.allCountries, { limit: 500 }),
    mine: await listLeads(tx, c.access, c.allCountries, { mine: true, limit: 500 }),
    brief: mikaOn ? await buildBrief(tx, c.access, c.allCountries) : null,
  }));
  const dayStart = new Date(); dayStart.setUTCHours(-8, 0, 0, 0);           // midnight in Malaysia
  if (dayStart.getTime() > Date.now()) dayStart.setUTCDate(dayStart.getUTCDate() - 1);
  const today = leads.filter((l) => new Date(l.created_at) >= dayStart).length;
  const untouched = leads.filter((l) => l.stage_key === "new");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 1100 }}>
      <section className="card" style={{ background: "var(--hero)", display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ width: 56, height: 56, borderRadius: "50%", background: "#E0F2FE", color: "#0369A1", display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 22 }} aria-hidden="true">M</span>
        <div>
          <div className="muted" style={{ fontSize: 13 }}>Mika · {c.brand.name}</div>
          <h1 style={{ margin: "4px 0", fontSize: 24 }}>Good day, {first}.</h1>
          <div className="muted">
            {untouched.length
              ? `${untouched.length} lead${untouched.length === 1 ? " is" : "s are"} waiting for a first contact. The longest has waited since ${new Date(untouched.at(-1)!.created_at).toLocaleDateString("en-MY", { timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short" })}.`
              : "No one is waiting for a first contact. Mika starts planning your day once your chat apps are connected."}
          </div>
        </div>
      </section>
      <section style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
        {[["New today", today, "/leads"], ["Waiting for first contact", untouched.length, "/leads?stage=new"], ["Yours, open", mine.length, "/leads?mine=1"]].map(([label, n, href]) => (
          <a key={String(label)} href={String(href)} className="card" style={{ textDecoration: "none", color: "var(--text)" }}>
            <div style={{ fontSize: 28, fontWeight: 700 }}>{n}</div>
            <div className="muted" style={{ fontSize: 14 }}>{label}</div>
          </a>
        ))}
      </section>
      {brief ? (
        <section className="card" aria-labelledby="brief-h">
          <h2 id="brief-h" style={{ marginTop: 0, fontSize: 16 }}>Today's brief</h2>
          {brief.empty ? <p className="muted" style={{ margin: 0 }}>Nothing is waiting for you. Mika will tell you when something comes in.</p> : (
            <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
              <BriefBlock title="Chats waiting for your reply" s={brief.chats} chat />
              <BriefBlock title="Hot leads" s={brief.hot} />
              <BriefBlock title="Waiting for a first contact" s={brief.waiting} />
              <BriefBlock title={`Your leads quiet for 3+ days`} s={brief.quiet} />
            </div>
          )}
          <p className="muted" style={{ fontSize: 13, marginBottom: 0 }}>Mika also emails this to you at 8:30 each morning. You can switch that off in <a href="/profile">My profile</a>.</p>
        </section>
      ) : null}
      <section className="card">
        <h2 style={{ marginTop: 0, fontSize: 16 }}>Your setup</h2>
        <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>
          <li>Brand: <b>{c.brand.name}</b> on the <b style={{ textTransform: "capitalize" }}>{c.brand.packageId}</b> package</li>
          <li>Countries you work in: <b>{c.countries.join(", ") || "none yet"}</b></li>
          <li>{c.isOwner ? "You are the brand owner." : "Your roles decide what you can see and do."}</li>
        </ul>
      </section>
    </div>
  );
}

function BriefBlock({ title, s, chat = false }: { title: string; s: BriefSection; chat?: boolean }) {
  if (!s.count) return null;
  return (
    <div>
      <h3 style={{ margin: "0 0 6px", fontSize: 14 }}>{title} <span className="muted">({s.count})</span></h3>
      <ul className="brief-list">
        {s.items.map((i) => (
          <li key={i.leadId + (i.conversationId ?? "")}>
            <a href={chat && i.conversationId ? `/inbox/${i.conversationId}` : `/leads/${i.leadId}`}>
              <span>{i.name}</span><span className="muted">{i.detail}</span>
            </a>
          </li>
        ))}
      </ul>
      {s.count > s.items.length ? <a href={chat ? "/inbox" : "/leads"} className="muted" style={{ fontSize: 13 }}>and {s.count - s.items.length} more →</a> : null}
    </div>
  );
}
