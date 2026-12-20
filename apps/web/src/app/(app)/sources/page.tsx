// Lead sources: where leads come from, and the secret link each website form sends to.
import { withBrand, listMetaPages, leadAdsProblems, stagedPages, LeadAdsError, type StagedPage } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireContext, allowed } from "@/lib/context";
import { AddSourceForm, NewLinkButton, EditSource } from "./SourceForms";
import { InstantForms } from "./InstantForms";
import { metaLeadsSettings, metaLeadsConfig } from "@/lib/metaLeads";

const KIND: Record<string, string> = { form: "Website form", meta_lead_ads: "Facebook Instant Form", import: "Imported lists", manual: "Added by hand", chat: "Chat" };

export default async function Sources({ searchParams }: { searchParams: Promise<{ meta?: string; msg?: string; pick?: string }> }) {
  const q = await searchParams;
  const result = q.meta && q.msg ? { ok: q.meta === "ok", text: q.msg.slice(0, 400) } : null;
  const c = await requireContext();
  const manage = allowed(c, "sources.manage");
  const data = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, async (tx) => ({
    pipelines: await tx.query<{ key: string; name: string }>("SELECT key, name FROM pipelines WHERE active ORDER BY position"),
    sources: await tx.query<{ id: string; name: string; kind: string; site: string | null; pipeline: string; pipeline_key: string; link_hint: string | null; link_created_at: string | null; leads: number; last: string | null }>(
      `SELECT s.id, s.name, s.kind, s.site, p.name AS pipeline, p.key AS pipeline_key, s.link_hint, s.link_created_at,
              (SELECT count(*)::int FROM leads l WHERE l.source_id = s.id) AS leads,
              (SELECT max(created_at) FROM leads l WHERE l.source_id = s.id) AS last
         FROM lead_sources s JOIN pipelines p ON p.id = s.pipeline_id WHERE s.active ORDER BY s.created_at`),
    pages: manage ? await listMetaPages(tx, c.brand.id) : [],
    problems: manage ? await leadAdsProblems(tx, c.brand.id) : { unmapped: 0, failed: 0, retrying: 0 },
  }));
  // The Pages Facebook just shared, waiting for the person to tick the ones to connect.
  let staged: StagedPage[] | null = null;
  let stagedError: string | null = null;
  const cfg = metaLeadsConfig();
  if (manage && q.pick && cfg) {
    try { staged = await stagedPages(database(), c.access, q.pick, cfg); }
    catch (e) { stagedError = e instanceof LeadAdsError ? e.message : "Couldn't open the list of Pages. Connect with Facebook again."; }
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 900 }}>
      <h1 style={{ margin: 0, fontSize: 24 }}>Lead sources</h1>
      <p className="muted" style={{ margin: 0 }}>Facebook Instant Forms connect below. Each website form gets its own secret link. When someone fills in the form, the lead appears here within seconds, in the right pipeline, with the right person.</p>
      <section className="card" style={{ padding: 0 }}>
        {data.sources.length === 0 ? <p className="muted" style={{ padding: 18, margin: 0 }}>No sources yet.</p> : data.sources.map((s) => (
          <div key={s.id} style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", padding: "12px 16px", borderBottom: "1px solid var(--line)" }}>
            <div style={{ flex: "1 1 260px" }}>
              <div style={{ fontWeight: 600 }}>{s.name}</div>
              <div className="muted" style={{ fontSize: 13 }}>
                {KIND[s.kind] ?? s.kind} → {s.pipeline}{s.site ? ` · ${s.site}` : ""} · {s.leads} lead{s.leads === 1 ? "" : "s"}
                {s.kind === "form" ? (s.link_hint ? ` · link ends …${s.link_hint}` : " · no link yet") : ""}
              </div>
            </div>
            {manage && s.kind === "form" ? <NewLinkButton sourceId={s.id} hasLink={!!s.link_hint} /> : null}
            {manage ? <EditSource id={s.id} name={s.name} site={s.site} kind={s.kind} pipelineKey={s.pipeline_key} pipelines={data.pipelines} /> : null}
          </div>
        ))}
      </section>
      {manage ? <InstantForms settings={metaLeadsSettings()} result={stagedError ? { ok: false, text: stagedError } : result} pick={staged && q.pick ? { id: q.pick, pages: staged } : null} pages={data.pages} pipelines={data.pipelines} problems={data.problems} /> : null}
      {manage ? <AddSourceForm pipelines={data.pipelines} /> : null}
    </div>
  );
}
