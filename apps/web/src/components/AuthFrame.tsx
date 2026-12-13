// The frame around pages before sign-in: the brand of this web address (its logo, name and colour), or
// Rakancode's own. Mobile first: the card fills a phone's width and centres on larger screens.
import type { ReactNode } from "react";
import { hostBrand } from "@/lib/hostBrand";
import { BrandColours } from "./BrandColours";

export async function AuthFrame({ children }: { children: ReactNode }) {
  const look = await hostBrand();
  const name = look?.name ?? "Rakancode";
  return (
    <main className="auth">
      <BrandColours accent={look?.accentColor ?? null} />
      <div className="auth-brand">
        {look?.logo
          ? <img src={look.logo} alt="" width={44} height={44} style={{ borderRadius: 10, objectFit: "contain" }} />
          : <span className="auth-mark" aria-hidden="true">{name.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 1).toUpperCase()}</span>}
        <span>{name}</span>
      </div>
      {children}
    </main>
  );
}

export async function brandNameForHost(): Promise<string> {
  return (await hostBrand())?.name ?? "Rakancode";
}
