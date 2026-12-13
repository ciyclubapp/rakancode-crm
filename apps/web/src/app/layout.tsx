import "./globals.css";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { textSizeFrom } from "@/lib/textSize";

import { hostBrand } from "@/lib/hostBrand";

// The tab shows the brand of this web address (e.g. "CIY.Club · CRM"), else Rakancode's own name.
export async function generateMetadata() {
  const look = await hostBrand();
  const icon = look?.favicon ?? look?.logo;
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
