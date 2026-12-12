import { requireContext } from "@/lib/context";

export default async function Desk() {
  const c = await requireContext();
  const first = c.user.name.split(" ")[0];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 1100 }}>
      <section className="card" style={{ background: "var(--hero)", display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ width: 56, height: 56, borderRadius: "50%", background: "#E0F2FE", color: "#0369A1", display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 22 }} aria-hidden="true">M</span>
        <div>
          <div className="muted" style={{ fontSize: 13 }}>Mika · {c.brand.name}</div>
          <h1 style={{ margin: "4px 0", fontSize: 24 }}>Good day, {first}.</h1>
          <div className="muted">Your workspace is ready. Mika starts planning your day once your chat apps and lead sources are connected.</div>
        </div>
      </section>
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
