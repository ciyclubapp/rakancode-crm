// The frame around pages before sign-in: the brand of this web address (its logo, name and colour), or
// Rakancode's own. Mobile first: the card fills a phone's width and centres on larger screens.
import type { ReactNode } from "react";
import { hostBrand } from "@/lib/hostBrand";
import { BrandColours } from "./BrandColours";
import { BrandMark } from "./BrandMark";

export async function AuthFrame({ children }: { children: ReactNode }) {
  const look = await hostBrand();
  const name = look?.name ?? "Rakancode";
  return (
    <main className="auth">
      <BrandColours accent={look?.accentColor ?? null} nameColor={look?.nameColor ?? null} />
      <div className="auth-brand">
        {look ? <BrandMark name={name} logo={look.logo} headerStyle={look.headerStyle} font={look.nameFont} size="auth" />
          : <BrandMark name={name} logo={null} size="auth" />}
      </div>
      {children}
    </main>
  );
}

export async function brandNameForHost(): Promise<string> {
  return (await hostBrand())?.name ?? "Rakancode";
}
