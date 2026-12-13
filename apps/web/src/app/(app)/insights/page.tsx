// Mika Insights: ask about your leads in plain words. Counts come from the app's own queries, limited to
// the leads you may see; Mika only picks the report and explains it.
import { notFound } from "next/navigation";
import { requireContext } from "@/lib/context";
import { mikaStatus } from "@/lib/ai";
import { Ask } from "./Ask";

export default async function Insights() {
  const c = await requireContext();
  if (!c.menus.insights) notFound();
  const m = mikaStatus(c.packageFeatures);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 900 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 24 }}>Mika Insights</h1>
        <p className="muted" style={{ margin: "4px 0 0" }}>Ask Mika about your leads. She counts only the leads you can see in {c.brand.name}.</p>
      </div>
      <Ask ready={m.ready} />
    </div>
  );
}
