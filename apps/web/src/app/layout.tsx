import "./globals.css";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { textSizeFrom } from "@/lib/textSize";

import { hostBrand } from "@/lib/hostBrand";

// A 1×1 transparent PNG.
const BLANK_ICON = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

// The tab shows the brand of this web address (e.g. "CIY.Club · CRM"), else Rakancode's own name.
export async function generateMetadata() {
  const look = await hostBrand();
  // A partner without its own image gets a blank icon, never Rakancode's.
  const icon = look ? (look.favicon ?? look.logo ?? BLANK_ICON) : null;
  return { title: look ? `${look.name} · CRM` : "Rakancode CRM", ...(icon ? { icons: { icon } } : {}) };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const jar = await cookies();
  const t = jar.get("rc_theme")?.value;
  const text = textSizeFrom(jar.get("rc_text")?.value);
  const theme = t === "warm" || t === "dark" ? t : "light";
  return (
    <html lang="en" data-theme={theme} data-text={text}>
      <body>{children}</body>
    </html>
  );
}
