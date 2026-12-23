"use client";
// Settings → New leads go to: one person per pipeline. "Shared by role" keeps the usual routing.
import { useState, useTransition } from "react";
import type { PipelineOwner } from "@rakancode/core";
import { setLeadOwnerAction } from "./leadOwnerActions";

function Row({ p, people, canEdit }: { p: PipelineOwner; people: { id: string; name: string }[]; canEdit: boolean }) {
  const [value, setValue] = useState(p.lead_owner_id ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", padding: "10px 0", borderTop: "1px solid var(--line)" }}>
      <strong style={{ flex: "1 1 180px" }}>{p.name}</strong>
      <select aria-label={`New leads in ${p.name} go to`} value={value} disabled={!canEdit || pending} style={{ flex: "1 1 220px" }}
        onChange={(e) => {
          const next = e.target.value, before = value; setValue(next); setMsg(null);
          start(async () => { const r = await setLeadOwnerAction(p.id, next || null); setMsg(r.ok ? "Saved" : r.message ?? "Couldn't save."); if (!r.ok) setValue(before); });
        }}>
        <option value="">Shared by role</option>
        {people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
      {msg ? <span className={msg === "Saved" ? "ok" : "error"} role="status" style={{ fontSize: 13 }}>{msg}</span> : null}
    </div>
  );
}

export function LeadOwners({ pipelines, people, canEdit }: { pipelines: PipelineOwner[]; people: { id: string; name: string }[]; canEdit: boolean }) {
  return <div>{pipelines.map((p) => <Row key={p.id} p={p} people={people} canEdit={canEdit} />)}</div>;
}
