"use client";
// Pick a photo; it is shrunk in the browser to 256 px (a few KB) and sent as a hidden field.
import { useState } from "react";

export function PhotoInput({ name, initial }: { name: string; initial?: string | null }) {
  const [value, setValue] = useState(initial ?? "");
  const [error, setError] = useState<string | null>(null);
  const pick = async (file: File | undefined) => {
    setError(null);
    if (!file) return;
    if (!file.type.startsWith("image/")) { setError("Choose an image file."); return; }
    const img = await createImageBitmap(file).catch(() => null);
    if (!img) { setError("That image couldn't be opened."); return; }
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    const s = Math.min(img.width, img.height);
    ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
    setValue(canvas.toDataURL("image/jpeg", 0.85));
  };
  return (
    <div className="field">
      <span>Photo (optional)</span>
      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        {value ? <img src={value} alt="" width={56} height={56} style={{ borderRadius: "50%", objectFit: "cover" }} /> : null}
        <input type="file" accept="image/*" onChange={(e) => pick(e.target.files?.[0])} />
        {value ? <button type="button" className="btn" onClick={() => setValue("")}>Remove</button> : null}
      </div>
      <input type="hidden" name={name} value={value} />
      {error ? <span className="error">{error}</span> : null}
    </div>
  );
}
