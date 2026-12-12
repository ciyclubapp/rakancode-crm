"use client";
// Light / Warm / Dark, remembered in a cookie so the server draws the right theme first time.
import { useState } from "react";

export type Theme = "light" | "warm" | "dark";

export function ThemePicker({ initial }: { initial: Theme }) {
  const [theme, setTheme] = useState<Theme>(initial);
  const pick = (t: Theme) => {
    setTheme(t);
    document.cookie = `rc_theme=${t}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.dataset.theme = t;
  };
  return (
    <div role="group" aria-label="Colour theme" style={{ display: "flex", gap: 4, background: "var(--soft)", borderRadius: 10, padding: 4 }}>
      {(["light", "warm", "dark"] as const).map((t) => (
        <button key={t} type="button" className="btn" aria-pressed={theme === t} onClick={() => pick(t)}
          style={{ flex: 1, border: 0, background: theme === t ? "var(--panel)" : "transparent", fontWeight: theme === t ? 700 : 500, textTransform: "capitalize" }}>{t}</button>
      ))}
    </div>
  );
}
