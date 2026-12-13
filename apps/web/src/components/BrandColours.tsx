// Paints the app in the brand's own colour: the accent and readable shades of it for each theme.
import { accentPalette } from "@rakancode/core";

export function BrandColours({ accent, nameColor }: { accent: string | null; nameColor?: string | null }) {
  // The brand name's colour: as chosen in light and warm; lightened in dark so it stays readable.
  const name = nameColor && /^#[0-9A-Fa-f]{6}$/.test(nameColor) ? nameColor : null;
  const nameCss = name ? `:root, [data-theme="light"], [data-theme="warm"] { --brand-name: ${name}; } [data-theme="dark"] { --brand-name: color-mix(in srgb, ${name} 55%, #fff); }` : "";
  if (!accent) return nameCss ? <style dangerouslySetInnerHTML={{ __html: nameCss }} /> : null;   // Rakancode's own teal from globals.css
  const p = accentPalette(accent);
  const css = `
:root, [data-theme="light"], [data-theme="warm"] {
  --accent: ${p.accent}; --accent-ink: ${p.ink};
  --active: color-mix(in srgb, ${p.accent} 12%, var(--panel));
  --active-ink: color-mix(in srgb, ${p.accent} 70%, #000);
  --link: color-mix(in srgb, ${p.accent} 75%, #000);
  --hero: color-mix(in srgb, ${p.accent} 9%, var(--panel));
}
[data-theme="dark"] {
  --accent: color-mix(in srgb, ${p.accent} 80%, #fff); --accent-ink: #0B0F14;
  --active: color-mix(in srgb, ${p.accent} 25%, var(--panel));
  --active-ink: color-mix(in srgb, ${p.accent} 45%, #fff);
  --link: color-mix(in srgb, ${p.accent} 55%, #fff);
  --hero: color-mix(in srgb, ${p.accent} 14%, var(--panel));
}
${nameCss}`;
  return <style dangerouslySetInnerHTML={{ __html: css }} />;
}
