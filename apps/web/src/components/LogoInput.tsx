"use client";
// Pick a logo: shrunk in the browser to fit 256 px (kept as PNG so transparent backgrounds stay clear)
// and sent as a hidden field. Square logos look best in the menu.
import { useState } from "react";

export function LogoInput({ name, initial, onChange }: { name: string; initial?: string | null; onChange?: (v: string) => void }) {
  // Shown: the current image (by address) or a newly picked one. Sent: "keep" until it's changed.
  const [value, setValue] = useState(initial ?? "");
  const [sent, setSent] = useState(initial ? "keep" : "");
  const [error, setError] = useState<string | null>(null);
  const set = (v: string) => { setValue(v); setSent(v); onChange?.(v); };
  const pick = async (file: File | undefined) => {
    setError(null);
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { setError("Choose a PNG, JPEG or WebP image."); return; }
    const img = await createImageBitmap(file).catch(() => null);
    if (!img) { setError("That image couldn't be opened."); return; }
    const scale = Math.min(1, 256 / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale)); canvas.height = Math.max(1, Math.round(img.height * scale));
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    let data = canvas.toDataURL("image/png");
    if (data.length > 290000) data = canvas.toDataURL("image/webp", 0.9);
    if (data.length > 290000) { setError("That logo is too detailed. Try a simpler or smaller image."); return; }
    set(data);
  };
  return (
    <div className="field">
      <span>Logo</span>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ width: 64, height: 64, borderRadius: 12, border: "1px dashed var(--line)", display: "inline-flex", alignItems: "center", justifyContent: "center", background: "var(--panel)", overflow: "hidden" }}>
          {value ? <img src={value} alt="Current logo" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} /> : <span className="muted" style={{ fontSize: 12 }}>None</span>}
        </span>
        <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Upload logo" onChange={(e) => pick(e.target.files?.[0])} />
        {value ? <button type="button" className="btn" onClick={() => set("")}>Remove</button> : null}
      </div>
      <span className="muted" style={{ fontSize: 13 }}>PNG with a transparent background works best. A square logo suits "Logo and name"; a wide logo suits "Logo only".</span>
      <input type="hidden" name={name} value={sent} />
      {error ? <span className="error" role="alert">{error}</span> : null}
    </div>
  );
}
