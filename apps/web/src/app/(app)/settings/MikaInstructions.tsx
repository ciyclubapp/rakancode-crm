"use client";
// What Mika should know: one text for the whole brand, one per pipeline (tone and facts per WhatsApp number).
import { useActionState } from "react";
import { saveInstructionsAction } from "../mika/actions";

function One({ pipelineId, title, hint, text, canEdit }: { pipelineId: string | null; title: string; hint: string; text: string; canEdit: boolean }) {
  const [state, act, pending] = useActionState(saveInstructionsAction, null);
  return (
    <form action={act} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <input type="hidden" name="pipeline" value={pipelineId ?? ""} />
      <label className="field">
        <strong>{title}</strong>
        <span className="muted" style={{ fontSize: 13 }}>{hint}</span>
        <textarea name="text" defaultValue={text} rows={pipelineId ? 5 : 8} maxLength={8000} disabled={!canEdit}
          style={{ width: "100%", font: "inherit", padding: "0.6rem", borderRadius: "0.6rem", border: "1px solid var(--line)", background: "var(--panel)", color: "var(--text)" }} />
      </label>
      {canEdit ? (
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <button className="btn" type="submit" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
          {state?.message ? <span role={state.ok ? "status" : "alert"} className={state.ok ? "muted" : "error"}>{state.message}</span> : null}
        </div>
      ) : null}
    </form>
  );
}

export function MikaInstructions({ brandName, brand, pipelines, canEdit }: { brandName: string; brand: string; pipelines: { id: string; name: string; text: string }[]; canEdit: boolean }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <p className="muted" style={{ margin: 0 }}>
        Mika uses these when she drafts replies and reads leads. Write plain facts and tone: what {brandName} offers, who it is for, where, how to book,
        and what to avoid. Don't put prices or grants here: Mika never quotes them, and drafts that mention them are held back.
      </p>
      {!canEdit ? <p className="muted" style={{ margin: 0 }}>Only the owner, a director or someone allowed to edit Mika's instructions can change these.</p> : null}
      <One pipelineId={null} title={`All of ${brandName}`} hint="Who you are, what you offer, locations, opening hours, how people book." text={brand} canEdit={canEdit} />
      {pipelines.map((p) => (
        <One key={p.id} pipelineId={p.id} title={p.name} hint={`Extra for ${p.name} leads: their questions, the next step you want, the tone (e.g. professional for business leads, warm for parents).`} text={p.text} canEdit={canEdit} />
      ))}
    </div>
  );
}
