// Settings: pipelines for now (more later). Adding a pipeline counts against the package.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { withBrand, addPipeline, PIPELINE_TEMPLATES, LimitReached } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireContext, requireWritableContext, allowed } from "@/lib/context";

async function addPipelineAction(form: FormData) {
  "use server";
  const c = await requireWritableContext();
  if (!allowed(c, "pipelines.manage")) redirect("/settings?error=" + encodeURIComponent("Only the brand owner or a director can add pipelines."));
  const template = String(form.get("template") ?? "");
  let error: string | null = null;
  try {
    await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => addPipeline(tx, c.brand.id, template, { type: "user", id: c.user.id }));
  } catch (e) {
    error = e instanceof LimitReached ? `Your ${c.brand.packageId} package allows ${e.max} pipeline${e.max === 1 ? "" : "s"}. Upgrade to add more.` : "Could not add the pipeline.";
  }
  revalidatePath("/settings");
  if (error) redirect("/settings?error=" + encodeURIComponent(error));
}

export default async function Settings({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const c = await requireContext();
  const pipelines = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) =>
    tx.query<{ key: string; name: string; stages: string }>(
      "SELECT p.key, p.name, string_agg(s.name, ' → ' ORDER BY s.position) FILTER (WHERE s.outcome <> 'lost') AS stages FROM pipelines p JOIN stages s ON s.pipeline_id = p.id WHERE p.active GROUP BY p.id ORDER BY p.position"));
  const have = new Set(pipelines.map((p) => p.key));
  const templates = Object.entries(PIPELINE_TEMPLATES).filter(([, t]) => !have.has(t.key));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 900 }}>
      <h1 style={{ margin: 0, fontSize: 24 }}>Settings</h1>
      {error ? <p className="error" role="alert" style={{ margin: 0 }}>{error}</p> : null}
      <section className="card">
        <h2 style={{ marginTop: 0, fontSize: 16 }}>Pipelines</h2>
        <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 8 }}>
          {pipelines.map((p) => <li key={p.key}><b>{p.name}</b><div className="muted" style={{ fontSize: 13 }}>{p.stages}</div></li>)}
        </ul>
        {allowed(c, "pipelines.manage") && templates.length ? (
          <form action={addPipelineAction} style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
            <select name="template" aria-label="Pipeline to add" style={{ flex: "1 1 220px", minHeight: 44, padding: "0 12px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", color: "var(--text)" }}>
              {templates.map(([id, t]) => <option key={id} value={id}>{t.name}</option>)}
            </select>
            <button className="btn primary" type="submit">Add pipeline</button>
          </form>
        ) : null}
      </section>
    </div>
  );
}
