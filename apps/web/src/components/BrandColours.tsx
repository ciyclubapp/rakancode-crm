// Paints the app in the brand's own colour: the accent and readable shades of it for each theme.
import { accentPalette } from "@rakancode/core";

export function BrandColours({ accent }: { accent: string | null }) {
  if (!accent) return null;                       // Rakancode's own teal from globals.css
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
}`;
  return <style dangerouslySetInnerHTML={{ __html: css }} />;
}
