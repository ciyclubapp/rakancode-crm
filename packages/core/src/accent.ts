// Brand look helpers (colour maths, fonts) with no database code, so screens in the browser can use them too.

/** Rakancode's own teal, used when a brand hasn't chosen a colour. */
export const DEFAULT_ACCENT = "#0F766E";

/** Colours derived from the accent for each theme: text on it, a soft tint, and a readable link colour. */
export function accentPalette(hex: string | null): { accent: string; ink: string } {
  const accent = hex && /^#[0-9A-Fa-f]{6}$/.test(hex) ? hex.toUpperCase() : DEFAULT_ACCENT;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const lum = 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  // White text when it reads better than near-black (contrast against white vs against #0F172A).
  const ink = (1.05 / (lum + 0.05)) >= ((lum + 0.05) / 0.0587) ? "#FFFFFF" : "#0F172A";
  return { accent, ink };
}

/** Fonts a brand can choose for its name (Google Fonts, loaded only for the letters of the name). */
export const BRAND_FONTS: { name: string; weight: number; style: string }[] = [
  { name: "Inter", weight: 800, style: "Clean (default)" },
  { name: "Poppins", weight: 700, style: "Modern" },
  { name: "Montserrat", weight: 800, style: "Bold" },
  { name: "Nunito", weight: 800, style: "Friendly" },
  { name: "Baloo 2", weight: 800, style: "Playful" },
  { name: "Fredoka", weight: 700, style: "Rounded" },
  { name: "Lilita One", weight: 400, style: "Fun" },
  { name: "Raleway", weight: 800, style: "Elegant" },
  { name: "Playfair Display", weight: 700, style: "Classic" },
  { name: "Roboto Slab", weight: 700, style: "Strong" },
  { name: "Orbitron", weight: 700, style: "Techy" },
  { name: "Pacifico", weight: 400, style: "Handwritten" },
];

/** Where a brand's logo or browser icon is served from (v changes when the image changes, so it can be cached for good). */
export function brandImageUrl(brandId: string, kind: "logo" | "favicon", version: string | null): string | null {
  return version ? `/api/brand/${brandId}/${kind}?v=${version}` : null;
}

/** Sent by the settings form when the logo or icon wasn't changed (so the image itself isn't sent back). */
export const KEEP_IMAGE = "keep";

/** Shown on sign-in pages when a brand hasn't written its own heading. */
export const DEFAULT_SIGN_IN_HEADING = "Sign in to CRM System";

export type HeaderStyle = "both" | "logo" | "name";

/** The stylesheet for one font, limited to the given letters (a few KB). Null for the default. */
export function fontHref(font: string | null | undefined, text: string): string | null {
  const f = BRAND_FONTS.find((x) => x.name === font);
  if (!f || f.name === "Inter") return null;
  const letters = [...new Set(text)].join("");
  return `https://fonts.googleapis.com/css2?family=${encodeURIComponent(f.name).replace(/%20/g, "+")}:wght@${f.weight}&display=swap&text=${encodeURIComponent(letters)}`;
}

export function fontStyle(font: string | null | undefined): { fontFamily?: string; fontWeight: number } {
  const f = BRAND_FONTS.find((x) => x.name === font);
  return f && f.name !== "Inter" ? { fontFamily: `"${f.name}", system-ui, sans-serif`, fontWeight: f.weight } : { fontWeight: 800 };
}
