"use client";
// "Pass to a branch" on a lead (decision 0010): the nearest branch that hasn't had it is suggested; the
// branch then has the brand's set time to take it or reply before it moves on.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { handToBranchAction } from "./actions";

export interface BranchOption { id: string; name: string; town: string | null; state: string | null; suggested: boolean; tried: boolean }

export function HandToBranch({ leadId, branches, minutes, current }: { leadId: string; branches: BranchOption[]; minutes: number; current: string | null }) {
  const [open, setOpen] = useState(false);
  const [unit, setUnit] = useState(branches.find((b) => b.suggested)?.id ?? branches[0]?.id ?? "");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  if (!branches.length) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {!open ? (
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button type="button" className="btn" onClick={() => setOpen(true)}>Pass to a branch</button>
          {current ? <span className="muted" style={{ fontSize: 14 }}>Now with {current}</span> : null}
        </div>
      ) : (
        <form style={{ display: "flex", flexDirection: "column", gap: 8 }} onSubmit={(e) => {
          e.preventDefault(); setMsg(null);
          start(async () => {
            const r = await handToBranchAction(leadId, unit, reason);
            setMsg({ ok: r.ok, text: r.message ?? (r.ok ? "Passed." : "Couldn't pass it.") });
            if (r.ok) { setOpen(false); router.refresh(); }
          });
        }}>
          <label className="field">Branch
            <select value={unit} onChange={(e) => setUnit(e.target.value)}>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}{b.town ? ` · ${b.town}` : ""}{b.suggested ? " (nearest)" : ""}{b.tried ? " (had it before)" : ""}</option>)}
            </select>
          </label>
          <label className="field">Note for the branch (optional)
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="e.g. lives in Subang, wants Saturday trial" />
          </label>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>The branch has {minutes} minutes to take it or reply. If not, it moves to the next nearest branch, then back to you.</p>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn primary" type="submit" disabled={pending || !unit}>{pending ? "Passing…" : "Pass to branch"}</button>
            <button className="btn" type="button" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      )}
      {msg ? <p className={msg.ok ? "ok" : "error"} role="status" style={{ margin: 0 }}>{msg.text}</p> : null}
    </div>
  );
}
