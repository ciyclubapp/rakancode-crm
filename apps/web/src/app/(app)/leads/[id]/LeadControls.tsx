"use client";
// Moving a lead between stages and editing its fields, with clear messages when something is missing.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { moveStageAction, setFieldAction } from "../actions";

export function StagePicker({ leadId, current, stages, disabled }: {
  leadId: string; current: string; disabled: boolean;
  stages: { key: string; name: string; outcome: string }[];
}) {
  const [value, setValue] = useState(current);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const change = (key: string) => {
    setValue(key);
    setMessage(null);
    start(async () => {
      const r = await moveStageAction(leadId, key);
      if (!r.ok) { setMessage(r.message ?? "Could not move the lead."); setValue(current); }
      router.refresh();
    });
  };
  return (
    <div>
      <label className="field">Stage
        <select value={value} disabled={disabled || pending} onChange={(e) => change(e.target.value)}>
          {stages.map((s) => <option key={s.key} value={s.key}>{s.name}{s.outcome === "won" ? " ✓" : ""}</option>)}
        </select>
      </label>
      {message ? <p className="error" role="alert" style={{ margin: "6px 0 0" }}>{message}</p> : null}
    </div>
  );
}

export function FieldEditor({ leadId, fieldKey, label, type, value, disabled }: {
  leadId: string; fieldKey: string; label: string; type: string; value: string; disabled: boolean;
}) {
  const [v, setV] = useState(value);
  const [state, setState] = useState<"idle" | "saving" | "saved" | string>("idle");
  const [, start] = useTransition();
  const save = () => {
    if (v === value) return;
    setState("saving");
    start(async () => {
      const r = await setFieldAction(leadId, fieldKey, v);
      setState(r.ok ? "saved" : (r.message ?? "Not saved"));
    });
  };
  const inputType = type === "date" ? "date" : type === "number" || type === "money" ? "text" : "text";
  return (
    <label className="field">
      <span>{label}{state === "saving" ? <span className="muted"> · saving</span> : state === "saved" ? <span className="muted"> · saved</span> : null}</span>
      <input type={inputType} inputMode={type === "number" || type === "money" ? "decimal" : undefined} value={v} disabled={disabled}
        onChange={(e) => { setV(e.target.value); setState("idle"); }} onBlur={save} />
      {state !== "idle" && state !== "saving" && state !== "saved" ? <span className="error">{state}</span> : null}
    </label>
  );
}
