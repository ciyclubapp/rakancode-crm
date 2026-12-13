"use client";
// Small / Regular / Large text, per person and per device, remembered in a cookie like the theme.
import { useState } from "react";
import type { TextSize } from "@/lib/textSize";

export function TextSizePicker({ initial }: { initial: TextSize }) {
  const [size, setSize] = useState<TextSize>(initial);
  const pick = (s: TextSize) => {
    setSize(s);
    document.cookie = `rc_text=${s}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.dataset.text = s;
  };
  return (
    <div role="group" aria-label="Text size" style={{ display: "flex", gap: 4, background: "var(--soft)", borderRadius: 10, padding: 4 }}>
      {(["small", "regular", "large"] as const).map((s) => (
        <button key={s} type="button" className="btn" aria-pressed={size === s} onClick={() => pick(s)}
          style={{ flex: 1, border: 0, background: size === s ? "var(--panel)" : "transparent", fontWeight: size === s ? 700 : 500,
            fontSize: s === "small" ? 13 : s === "large" ? 17 : 15, textTransform: "capitalize" }}>{s}</button>
      ))}
    </div>
  );
}
