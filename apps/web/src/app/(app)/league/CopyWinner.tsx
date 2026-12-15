"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { copyTheWinnerAction } from "./actions";

export function CopyWinner({ country, days, disabled }: { country: string; days: number; disabled: boolean }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <button className="btn primary" type="button" disabled={disabled || pending} style={{ alignSelf: "flex-start" }} onClick={() => start(async () => {
        setMsg(null);
        const r = await copyTheWinnerAction(country, days);
        if (!r.ok) setMsg(r.message ?? "Couldn't do it."); else router.refresh();
      })}>{pending ? "Mika is reading the chats…" : "✦ Copy the winner"}</button>
      {msg ? <span className="error" role="alert">{msg}</span> : null}
    </div>
  );
}
