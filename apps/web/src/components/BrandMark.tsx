// The brand at the top of the menu and of the sign-in pages: its name, its logo, or both, as the brand
// chose, with the name in the brand's font. No hooks, so it works in server and browser components.
import { fontHref, fontStyle, type HeaderStyle } from "@rakancode/core/accent";

export interface BrandMarkProps { name: string; logo: string | null; headerStyle?: HeaderStyle | null; font?: string | null; size?: "menu" | "auth" }

export function BrandInitial({ name, px }: { name: string; px: number }) {
  return (
    <span aria-hidden="true" style={{ width: px, height: px, borderRadius: Math.round(px / 4.5), background: "var(--accent)", color: "var(--accent-ink)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: px * 0.48, flex: "none" }}>
      {name.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 1).toUpperCase() || "R"}
    </span>
  );
}

export function BrandMark({ name, logo, headerStyle, font, size = "menu" }: BrandMarkProps) {
  const style = headerStyle === "logo" && logo ? "logo" : headerStyle === "name" ? "name" : "both";
  const px = size === "auth" ? 44 : 36;
  const href = style !== "logo" ? fontHref(font, name) : null;
  const nameEl = (
    <span className="label" style={{ ...fontStyle(font), color: "var(--brand-name, inherit)", fontSize: size === "auth" ? "1.35rem" : "1.1rem", lineHeight: 1.2, overflowWrap: "anywhere" }}>{name}</span>
  );
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 10, minHeight: px, minWidth: 0 }} aria-label={name}>
      {href ? <link rel="stylesheet" href={href} /> : null}
      {style === "logo" ? (
        // Logo only: shown at its own shape, up to the space available.
        <img src={logo!} alt={name} style={{ maxHeight: size === "auth" ? 64 : 48, maxWidth: size === "auth" ? 260 : "100%", width: "auto", height: "auto", objectFit: "contain" }} />
      ) : (
        <>
          {style === "both" ? (logo
            ? <img src={logo} alt="" width={px} height={px} style={{ borderRadius: 8, objectFit: "contain", flex: "none" }} />
            : <BrandInitial name={name} px={px} />) : null}
          {nameEl}
        </>
      )}
    </span>
  );
}
