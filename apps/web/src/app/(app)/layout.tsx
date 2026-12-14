import type { ReactNode } from "react";
import { withBrand, waitingHandoffCount } from "@rakancode/core";
import { requireContext } from "@/lib/context";
import { database } from "@/lib/db";
import { Shell } from "@/components/Shell";
import { BrandColours } from "@/components/BrandColours";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const c = await requireContext();
  // Brands with their own branding never show Rakancode's icon, even without an image of their own.
  const icon = c.brand.favicon ?? c.brand.logo ?? (c.packageFeatures.includes("own_branding") ? "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==" : null);
  return { title: `${c.brand.name} · CRM`, ...(icon ? { icons: { icon } } : {}) };
}

export default async function AppLayout({ children }: { children: ReactNode }) {
  const c = await requireContext();
  // Hand-offs waiting for someone, on leads this person can see (or was alerted about).
  const waiting = c.menus.handoffs
    ? await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => waitingHandoffCount(tx, c.access, c.allCountries)).catch(() => 0)
    : 0;
  return (
    <>
    <BrandColours accent={c.brand.accentColor} nameColor={c.brand.nameColor} />
    <Shell brandName={c.brand.name} brandLogo={c.brand.logo} headerStyle={c.brand.headerStyle} nameFont={c.brand.nameFont} showCredit={!c.packageFeatures.includes("own_branding")} brandId={c.brand.id} brands={c.brands} menus={c.menus}
      userName={c.displayName} photo={c.photo} isMaster={c.isMaster} staffId={c.staffId} theme={c.theme} collapsed={c.menuCollapsed} badges={{ handoffs: waiting }}>
      {c.readOnly ? <p role="status" className="card" style={{ margin: "0 0 14px", background: "var(--hero)" }}>This account is read-only for now: you can look, but changes are paused. New leads still arrive. Please contact your account owner.</p> : null}
      {children}
    </Shell>
    </>
  );
}
