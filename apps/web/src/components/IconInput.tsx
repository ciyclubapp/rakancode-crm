"use client";
// Pick a browser icon: cut to a square and shrunk to 64 px PNG in the browser (a few KB).
import { useState } from "react";

export function IconInput({ name, initial, fallback }: { name: string; initial?: string | null; fallback?: string | null }) {
  // Shown: the current image (by address) or a newly picked one. Sent: "keep" until it's changed.
  const [value, setValue] = useState(initial ?? "");
  const [sent, setSent] = useState(initial ? "keep" : "");
  const [error, setError] = useState<string | null>(null);
  const pick = async (file: File | undefined) => {
    setError(null);
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { setError("Choose a PNG, JPEG or WebP image."); return; }
    const img = await createImageBitmap(file).catch(() => null);
    if (!img) { setError("That image couldn't be opened."); return; }
    const size = 64, s = Math.min(img.width, img.height);
    const canvas = document.createElement("canvas");
    canvas.width = size; canvas.height = size;
    canvas.getContext("2d")!.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
    const d = canvas.toDataURL("image/png"); setValue(d); setSent(d);
  };
  const shown = value || fallback || "";
  return (
    <div className="field">
      <span>Browser icon</span>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        {/* How it looks on a browser tab */}
        <span aria-hidden="true" style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "6px 12px", borderRadius: "10px 10px 0 0", background: "var(--soft)", border: "1px solid var(--line)", borderBottom: 0, fontSize: 13, minWidth: 150 }}>
          {shown ? <img src={shown} alt="" width={16} height={16} style={{ objectFit: "contain" }} /> : <span style={{ width: 16, height: 16, borderRadius: 3, background: "var(--accent)" }} />}
          Your brand · CRM
        </span>
        <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Upload browser icon" onChange={(e) => pick(e.target.files?.[0])} />
        {value ? <button type="button" className="btn" onClick={() => { setValue(""); setSent(""); }}>Remove</button> : null}
      </div>
      <span className="muted" style={{ fontSize: 13 }}>The small picture on the browser tab. A simple square image works best. Without one, your logo is used.</span>
      <input type="hidden" name={name} value={sent} />
      {error ? <span className="error" role="alert">{error}</span> : null}
    </div>
  );
}
