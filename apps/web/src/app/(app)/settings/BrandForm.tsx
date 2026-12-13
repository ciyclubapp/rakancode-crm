"use client";
// Brand look: name, logo, colour and contact details, with a live preview of the menu header and a chat bubble.
import { useState } from "react";
import { accentPalette } from "@rakancode/core/accent";
import { LogoInput } from "@/components/LogoInput";
import { PhoneInput } from "@/components/PhoneInput";

const PRESETS: [string, string][] = [
  ["Rakancode teal", "#0F766E"], ["Sky blue", "#0EA5E9"], ["Royal blue", "#2563EB"], ["Violet", "#7C3AED"],
  ["Rose", "#E11D48"], ["Orange", "#EA580C"], ["Green", "#16A34A"], ["Black", "#111827"],
];

export function BrandForm({ action, initial, phone, canEdit }: {
  action: (f: FormData) => Promise<void>;
  initial: { name: string; logo: string | null; accent_color: string | null; website: string | null; contact_email: string | null };
  phone: { code: string; number: string }; canEdit: boolean;
}) {
  const [name, setName] = useState(initial.name);
  const [logo, setLogo] = useState(initial.logo ?? "");
  const [colour, setColour] = useState(initial.accent_color ?? "#0F766E");
  const p = accentPalette(colour);
  return (
    <form action={action} className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Brand</h2>
      <p className="muted" style={{ margin: 0, fontSize: 14 }}>Your team sees your name, logo and colour everywhere in the CRM.</p>
      <fieldset disabled={!canEdit} style={{ border: 0, padding: 0, margin: 0, minWidth: 0, display: "flex", flexDirection: "column", gap: 14 }}>
        <label className="field">Brand name<input name="name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} /></label>
        <LogoInput name="logo" initial={initial.logo} onChange={setLogo} />
        <div className="field">
          <span>Brand colour</span>
          <div role="radiogroup" aria-label="Brand colour" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            {PRESETS.map(([label, hex]) => (
              <button key={hex} type="button" role="radio" aria-checked={colour.toUpperCase() === hex} aria-label={label} title={label} onClick={() => setColour(hex)}
                style={{ width: 36, height: 36, borderRadius: "50%", background: hex, cursor: "pointer", border: colour.toUpperCase() === hex ? "3px solid var(--text)" : "2px solid var(--panel)", boxShadow: "0 0 0 1px var(--line)" }} />
            ))}
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 14 }}>Custom
              <input type="color" value={colour} onChange={(e) => setColour(e.target.value.toUpperCase())} aria-label="Custom colour" style={{ width: 44, height: 36, border: 0, background: "none", padding: 0 }} />
            </label>
            <code style={{ fontSize: 13 }}>{colour.toUpperCase()}</code>
          </div>
          <input type="hidden" name="accent_color" value={colour} />
        </div>
        <div aria-label="Preview" style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center", padding: 12, borderRadius: 12, background: "var(--soft)" }}>
          <span className="muted" style={{ fontSize: 13, width: "100%" }}>Preview</span>
          <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {logo ? <img src={logo} alt="" width={36} height={36} style={{ borderRadius: 8, objectFit: "contain", background: "var(--panel)" }} />
              : <span style={{ width: 36, height: 36, borderRadius: 8, background: p.accent, color: p.ink, display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 800 }}>{name.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 1).toUpperCase() || "?"}</span>}
            <b style={{ fontSize: 17 }}>{name || "Your brand"}</b>
          </span>
          <span style={{ background: p.accent, color: p.ink, padding: "8px 12px", borderRadius: "12px 3px 12px 12px", fontSize: 14 }}>Hi! Yes, we have Saturday classes.</span>
          <span style={{ background: p.accent, color: p.ink, padding: "6px 14px", borderRadius: 8, fontWeight: 600, fontSize: 14 }}>Button</span>
        </div>
        <label className="field">Website<input name="website" defaultValue={initial.website ?? ""} placeholder="ciyclub.com" inputMode="url" /></label>
        <label className="field">Contact email<input name="contact_email" type="email" defaultValue={initial.contact_email ?? ""} placeholder="hello@yourbrand.com" /></label>
        <PhoneInput name="contact_phone" label="Contact number" defaultCode={phone.code} defaultNumber={phone.number} required={false} />
        {canEdit ? <button className="btn primary" type="submit" style={{ alignSelf: "flex-start" }}>Save brand</button> : <p className="muted" style={{ margin: 0 }}>Only the owner or someone with brand settings can change this.</p>}
      </fieldset>
    </form>
  );
}
