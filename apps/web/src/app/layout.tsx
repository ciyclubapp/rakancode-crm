import "./globals.css";
import type { ReactNode } from "react";
import { cookies } from "next/headers";

export const metadata = { title: "Rakancode CRM" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const t = (await cookies()).get("rc_theme")?.value;
  const theme = t === "warm" || t === "dark" ? t : "light";
  return (
    <html lang="en" data-theme={theme}>
      <body>{children}</body>
    </html>
  );
}
