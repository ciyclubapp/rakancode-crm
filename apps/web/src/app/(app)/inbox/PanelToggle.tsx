"use client";
// Shows or hides the lead panel. On wide screens it sits beside the chat and the choice is remembered in a
// cookie (so the server draws it right first time); on smaller screens it opens as a sheet over the chat.
import { useState } from "react";

function frame(): HTMLElement | null { return document.querySelector(".ibx"); }
const wide = () => window.innerWidth > 1100;

export function PanelToggle({ initial }: { initial: "open" | "closed" }) {
  const [open, setOpen] = useState(initial === "open");
  const toggle = () => {
    const f = frame();
    if (!f) return;
    if (wide()) {
      const o = f.dataset.panel !== "open";
      f.dataset.panel = o ? "open" : "closed";
      document.cookie = `rc_panel=${o ? "open" : "closed"}; path=/; max-age=31536000; samesite=lax`;
      setOpen(o);
    } else {
      const o = f.dataset.sheet !== "open";
      f.dataset.sheet = o ? "open" : "closed";
      setOpen(o);
    }
  };
  return (
    <button type="button" className="icon-btn" onClick={toggle} aria-pressed={open} aria-label="Lead details" title="Lead details" data-panel-toggle>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" />
      </svg>
    </button>
  );
}

export function PanelClose() {
  return (
    <button type="button" className="icon-btn panel-close" aria-label="Close lead details"
      onClick={() => { (document.querySelector("[data-panel-toggle]") as HTMLButtonElement | null)?.click(); }}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
    </button>
  );
}
