import "./globals.css";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { textSizeFrom } from "@/lib/textSize";

export const metadata = { title: "Rakancode CRM" };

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
