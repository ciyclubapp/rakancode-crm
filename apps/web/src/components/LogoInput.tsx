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
  const [info, setInfo] = useState<string | null>(null);
  const pick = async (file: File | undefined) => {
    setError(null); setInfo(null);
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { setError("Choose a PNG, JPEG or WebP image."); return; }
    if (file.size > 15 * 1024 * 1024) { setError("That file is over 15 MB. Choose a smaller image."); return; }
    const img = await createImageBitmap(file).catch(() => null);
    if (!img) { setError("That image couldn't be opened."); return; }
    // Already small and within 256 px: keep it exactly as it is.
    if (file.size <= TARGET && Math.max(img.width, img.height) <= 256 && file.type !== "image/jpeg") {
      const data = await new Promise<string>((ok) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result)); fr.readAsDataURL(file); });
      setInfo(`Saved as uploaded: ${img.width}×${img.height} px, ${kb(file.size)}.`);
      set(data);
      return;
    }
    const r = compressLogo(img);
    if (!r) { setError("That logo is too detailed to make small enough. Try a simpler image."); return; }
    setInfo(`Saved at ${r.w}×${r.h} px, ${kb(r.bytes)} (from ${kb(file.size)}).`);
    set(r.data);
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
      {info ? <span role="status" style={{ fontSize: 13 }}>{info}</span> : null}
      <span className="muted" style={{ fontSize: 13 }}>Large images are made smaller automatically. PNG with a transparent background works best. A square logo suits "Logo and name"; a wide logo suits "Logo only".</span>
      <input type="hidden" name={name} value={sent} />
      {error ? <span className="error" role="alert">{error}</span> : null}
    </div>
  );
}

const TARGET = 40 * 1024;          // aim: a logo of 40 KB or less
const LIMIT = 200 * 1024;          // never save more than this

function kb(n: number): string { return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`; }
function bytesOf(dataUrl: string): number { return Math.floor((dataUrl.length - dataUrl.indexOf(",") - 1) * 3 / 4); }

/**
 * Makes a logo light: fits it in 256 px (then 224, 192 if needed), tries PNG, then WebP at falling
 * quality (both keep transparency), and keeps the first result under 40 KB, or else the smallest one.
 */
function compressLogo(img: ImageBitmap): { data: string; w: number; h: number; bytes: number } | null {
  let best: { data: string; w: number; h: number; bytes: number } | null = null;
  for (const size of [256, 224, 192]) {
    const scale = Math.min(1, size / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale)); canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const tries = [canvas.toDataURL("image/png"), ...[0.92, 0.85, 0.75, 0.65].map((q) => canvas.toDataURL("image/webp", q))]
      .filter((d) => /^data:image\/(png|webp);/.test(d));            // a browser without WebP gives PNG back
    for (const data of tries) {
      const bytes = bytesOf(data);
      if (!best || bytes < best.bytes) best = { data, w: canvas.width, h: canvas.height, bytes };
      if (bytes <= TARGET) return { data, w: canvas.width, h: canvas.height, bytes };
    }
  }
  return best && best.bytes <= LIMIT ? best : null;
}
