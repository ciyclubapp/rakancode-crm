// Phone "More" tab: the menus that don't fit in the bottom bar, the theme and sign-out.
import { requireContext } from "@/lib/context";
import { signOut } from "@/app/actions";
import { ThemePicker } from "@/components/ThemePicker";

const LABELS: Record<string, [string, string]> = {
  handoffs: ["/handoffs", "Hand-offs"], league: ["/league", "Branch league"], insights: ["/insights", "Mika Insights"], newsroom: ["/newsroom", "Mika's newsroom"],
  sequences: ["/sequences", "Sequences"], sources: ["/sources", "Lead sources"], reports: ["/reports", "Reports"],
  team: ["/team", "Team & roles"], settings: ["/settings", "Settings"],
};

export default async function More() {
  const c = await requireContext();
  const items = Object.entries(LABELS).filter(([k]) => c.menus[k as keyof typeof c.menus]);
  if (c.isMaster) items.push(["platform", ["/platform", "Platform console"]]);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 520 }}>
      <h1 style={{ fontSize: 22, margin: 0 }}>More</h1>
      <div className="card" style={{ padding: 0 }}>
        {items.map(([k, [href, label]]) => (
          <a key={k} href={href} style={{ display: "flex", minHeight: 48, alignItems: "center", padding: "0 16px", borderBottom: "1px solid var(--line)", color: "var(--text)", textDecoration: "none" }}>{label}</a>
        ))}
      </div>
      <div className="card">
        <div className="muted" style={{ fontSize: 13, marginBottom: 8 }}>Theme</div>
        <ThemePicker initial={c.theme} />
      </div>
      <div className="card">
        <div className="muted" style={{ fontSize: 13 }}>Signed in as</div>
        <div style={{ fontWeight: 600 }}>{c.user.email}</div>
        <a className="btn" href="/profile" style={{ marginTop: 12, width: "100%" }}>My profile</a>
        <form action={signOut} style={{ marginTop: 12 }}>
          <button className="btn" type="submit" style={{ width: "100%" }}>Sign out</button>
        </form>
      </div>
    </div>
  );
}
