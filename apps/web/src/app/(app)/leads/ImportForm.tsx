"use client";
// Import a CSV into the current pipeline. Excel and Google Sheets: File → Download / Save as → CSV.
import { useActionState } from "react";
import { importCsvAction, type ImportResult } from "./actions";

export function ImportForm({ pipelineKey, pipelineName }: { pipelineKey: string; pipelineName: string }) {
  const [state, action, pending] = useActionState<ImportResult | null, FormData>(importCsvAction, null);
  return (
    <details className="card">
      <summary style={{ cursor: "pointer", fontWeight: 600, minHeight: 32 }}>Import a list into {pipelineName}</summary>
      <form action={action} style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 10 }}>
        <input type="hidden" name="pipeline" value={pipelineKey} />
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          A CSV file with a header row, up to 500 rows. From Excel or Google Sheets, choose File → Download (or Save as) → CSV.
          Columns like Name, Phone, WhatsApp, Email and Country are recognised; other columns are kept with the lead.
          People already open in this pipeline are updated, not duplicated.
        </p>
        <input type="file" name="file" accept=".csv,text/csv" required />
        <button className="btn primary" type="submit" disabled={pending}>{pending ? "Importing…" : "Import"}</button>
        {state ? (
          <div role="status" style={{ fontSize: 14 }}>
            {state.message ? <p className={state.ok ? "" : "error"} style={{ margin: 0 }}>{state.message}</p> : null}
            {state.ok ? <p style={{ margin: 0 }}><b>{state.created}</b> new, <b>{state.merged}</b> added to existing leads, <b>{state.rejected.length}</b> skipped.</p> : null}
            {state.rejected.length ? (
              <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                {state.rejected.slice(0, 20).map((r) => <li key={r.row}>Row {r.row}: {r.reason}</li>)}
              </ul>
            ) : null}
          </div>
        ) : null}
      </form>
    </details>
  );
}
