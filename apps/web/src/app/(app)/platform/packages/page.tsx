import { listPackages } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireMaster } from "@/lib/master";
import { PlatformNav } from "../PlatformNav";

// A limit that belongs to a feature the package doesn't include is "Not included", not "Unlimited".
const FEATURE_OF: Record<string, string> = { insights_per_month: "insights", ai_replies_per_month: "ai_replies" };

const LIMIT_LABEL: Record<string, string> = { users: "People", branches: "Branches", countries: "Countries", pipelines: "Pipelines", chat_accounts: "Chat numbers", leads_per_month: "Leads a month", ai_replies_per_month: "Mika replies a month", insights_per_month: "Mika Insights a month" };

export default async function Packages() {
  const c = await requireMaster();
  const packages = await listPackages(database(), c.user.id);
  const keys = [...new Set(packages.flatMap((p) => Object.keys(p.limits)))];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 1100 }}>
      <PlatformNav current="packages" />
      <div className="card" style={{ overflowX: "auto", padding: 0 }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead><tr><th style={{ textAlign: "left", padding: 12 }}></th>{packages.map((p) => <th key={p.id} style={{ textAlign: "left", padding: 12 }}>{p.name}<div className="muted" style={{ fontWeight: 400 }}>{p.brands} brand{p.brands === 1 ? "" : "s"}</div></th>)}</tr></thead>
          <tbody>
            {keys.map((k) => (
              <tr key={k} style={{ borderTop: "1px solid var(--line)" }}>
                <td style={{ padding: 12 }} className="muted">{LIMIT_LABEL[k] ?? k}</td>
                {packages.map((p) => <td key={p.id} style={{ padding: 12 }}>{FEATURE_OF[k] && !p.features.includes(FEATURE_OF[k]) ? <span className="muted">Not included</span> : p.limits[k] === null || p.limits[k] === undefined ? "Unlimited" : p.limits[k] === "per_branch" ? "1 per branch" : String(p.limits[k])}</td>)}
              </tr>
            ))}
            <tr style={{ borderTop: "1px solid var(--line)" }}>
              <td style={{ padding: 12, verticalAlign: "top" }} className="muted">Features</td>
              {packages.map((p) => <td key={p.id} style={{ padding: 12, verticalAlign: "top" }}>{p.features.map((f) => f.replace(/_/g, " ")).join(", ")}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="muted" style={{ margin: 0, fontSize: 14 }}>Prices and editing packages come with subscriptions.</p>
    </div>
  );
}
