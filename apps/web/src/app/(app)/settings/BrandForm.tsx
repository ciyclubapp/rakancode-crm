"use client";
// Brand look: name, logo, colour and contact details, with a live preview of the menu header and a chat bubble.
import { useState } from "react";
import { accentPalette, BRAND_FONTS, fontHref, DEFAULT_SIGN_IN_HEADING, type HeaderStyle } from "@rakancode/core/accent";
import { BrandMark } from "@/components/BrandMark";
import { IconInput } from "@/components/IconInput";
import { LogoInput } from "@/components/LogoInput";
import { PhoneInput } from "@/components/PhoneInput";

const PRESETS: [string, string][] = [
  ["Rakancode teal", "#0F766E"], ["Sky blue", "#0EA5E9"], ["Royal blue", "#2563EB"], ["Violet", "#7C3AED"],
  ["Rose", "#E11D48"], ["Orange", "#EA580C"], ["Green", "#16A34A"], ["Black", "#111827"],
];

export function BrandForm({ action, initial, phone, canEdit }: {
  action: (f: FormData) => Promise<void>;
  initial: { name: string; logo: string | null; accent_color: string | null; favicon: string | null; header_style: HeaderStyle; name_font: string | null; sign_in_heading: string | null; name_color: string | null; website: string | null; contact_email: string | null };
  phone: { code: string; number: string }; canEdit: boolean;
}) {
  const [name, setName] = useState(initial.name);
  const [logo, setLogo] = useState(initial.logo ?? "");
  const [colour, setColour] = useState(initial.accent_color ?? "#0F766E");
  const [headerStyle, setHeaderStyle] = useState<HeaderStyle>(initial.header_style);
  const [font, setFont] = useState(initial.name_font ?? "Inter");
  const [nameColor, setNameColor] = useState(initial.name_color ?? "");
  const nameVar = { ["--brand-name" as string]: nameColor || "var(--text)" };
  const p = accentPalette(colour);
  return (
    <form action={action} className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Brand</h2>
      <p className="muted" style={{ margin: 0, fontSize: 14 }}>Your team sees your name, logo and colour everywhere in the CRM.</p>
      <fieldset disabled={!canEdit} style={{ border: 0, padding: 0, margin: 0, minWidth: 0, display: "flex", flexDirection: "column", gap: 14 }}>
        <label className="field">Brand name<input name="name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} /></label>
        <LogoInput name="logo" initial={initial.logo} onChange={(v) => { setLogo(v); if (!v && headerStyle === "logo") setHeaderStyle("both"); }} />
        <div className="field">
          <span>At the top, show</span>
          <div role="radiogroup" aria-label="At the top, show" style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))" }}>
            {([["both", "Logo and name"], ["logo", "Logo only"], ["name", "Name only"]] as [HeaderStyle, string][]).map(([v, label]) => (
              <label key={v} style={{ display: "flex", flexDirection: "column", gap: 8, padding: 10, borderRadius: 10, cursor: v === "logo" && !logo ? "not-allowed" : "pointer", opacity: v === "logo" && !logo ? 0.5 : 1,
                border: headerStyle === v ? "2px solid var(--accent)" : "1px solid var(--line)", background: "var(--panel)" }}>
                <span style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 14 }}>
                  <input type="radio" name="header_style" value={v} checked={headerStyle === v} disabled={v === "logo" && !logo} onChange={() => setHeaderStyle(v)} />{label}
                </span>
                <span style={{ ["--accent" as string]: p.accent, ["--accent-ink" as string]: p.ink, ...nameVar, pointerEvents: "none", overflow: "hidden" }}>
                  <BrandMark name={name || "Your brand"} logo={logo || null} headerStyle={v} font={font} />
                </span>
              </label>
            ))}
          </div>
          {!logo ? <span className="muted" style={{ fontSize: 13 }}>Upload a logo to show the logo only.</span> : null}
        </div>
        <label className="field">Brand name font
          <select name="name_font" value={font} onChange={(e) => setFont(e.target.value)}>
            {BRAND_FONTS.map((f) => <option key={f.name} value={f.name}>{f.name} · {f.style}</option>)}
          </select>
          {headerStyle === "logo" ? <span className="muted" style={{ fontSize: 13 }}>The name isn't shown with "Logo only".</span> : null}
        </label>
        <div aria-label="Font samples" style={{ display: "grid", gap: 6, gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))" }}>
          {BRAND_FONTS.map((f) => {
            const href = fontHref(f.name, name || "Your brand");
            return (
              <button key={f.name} type="button" onClick={() => setFont(f.name)} disabled={headerStyle === "logo"} aria-pressed={font === f.name} title={f.name}
                style={{ textAlign: "left", padding: "8px 10px", borderRadius: 8, cursor: "pointer", background: "var(--panel)", color: "var(--text)",
                  border: font === f.name ? "2px solid var(--accent)" : "1px solid var(--line)", overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>
                {href ? <link rel="stylesheet" href={href} /> : null}
                <span style={{ fontFamily: f.name === "Inter" ? undefined : `"${f.name}"`, fontWeight: f.weight, fontSize: 17, color: nameColor || undefined }}>{name || "Your brand"}</span>
                <span className="muted" style={{ display: "block", fontSize: 11 }}>{f.name}</span>
              </button>
            );
          })}
        </div>
        <div className="field">
          <span>Brand name colour</span>
          <div role="radiogroup" aria-label="Brand name colour" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button type="button" role="radio" aria-checked={!nameColor} onClick={() => setNameColor("")} className="pill" aria-pressed={!nameColor}>Normal text</button>
            <button type="button" role="radio" aria-checked={nameColor.toUpperCase() === colour.toUpperCase()} onClick={() => setNameColor(colour.toUpperCase())} className="pill" aria-pressed={nameColor.toUpperCase() === colour.toUpperCase()}>Same as brand colour</button>
            {PRESETS.map(([label, hex]) => (
              <button key={hex} type="button" role="radio" aria-checked={nameColor.toUpperCase() === hex} aria-label={`Name in ${label}`} title={label} onClick={() => setNameColor(hex)}
                style={{ width: 30, height: 30, borderRadius: "50%", background: hex, cursor: "pointer", border: nameColor.toUpperCase() === hex ? "3px solid var(--text)" : "2px solid var(--panel)", boxShadow: "0 0 0 1px var(--line)" }} />
            ))}
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 14 }}>Custom
              <input type="color" value={nameColor || "#111827"} onChange={(e) => setNameColor(e.target.value.toUpperCase())} aria-label="Custom name colour" style={{ width: 40, height: 32, border: 0, background: "none", padding: 0 }} />
            </label>
          </div>
          <span className="muted" style={{ fontSize: 13 }}>In the dark theme the colour is lightened so the name stays readable.</span>
          <input type="hidden" name="name_color" value={nameColor} />
        </div>
        <label className="field">Sign-in heading
          <input name="sign_in_heading" defaultValue={initial.sign_in_heading ?? ""} placeholder={DEFAULT_SIGN_IN_HEADING} maxLength={80} />
          <span className="muted" style={{ fontSize: 13 }}>The title on your sign-in page. Leave empty for "{DEFAULT_SIGN_IN_HEADING}".</span>
        </label>
        <IconInput name="favicon" initial={initial.favicon} fallback={logo || null} />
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
          <span style={{ ["--accent" as string]: p.accent, ["--accent-ink" as string]: p.ink, ...nameVar }}>
            <BrandMark name={name || "Your brand"} logo={logo || null} headerStyle={headerStyle} font={font} />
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
