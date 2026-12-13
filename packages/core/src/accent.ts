// Brand colour maths with no database code, so screens in the browser can use it too.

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
