import type { ReactNode } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { withBrand, waitingHandoffCount } from "@rakancode/core";
import { requireContext } from "@/lib/context";
import { database } from "@/lib/db";
import { appEnv } from "@/lib/env";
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
  // White label: someone who works in a brand with its own address (e.g. crm.ciyclub.app) is sent there if they
  // opened the CRM on another address (e.g. Rakancode's). The Master Admin's visits to a brand stay where they are.
  if (!c.isMaster && appEnv().ENVIRONMENT !== "local") {
    const h = await headers();
    const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").toLowerCase().replace(/:\d+$/, "");
    const own = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) =>
      tx.query<{ host: string }>("SELECT host FROM brand_web_addresses WHERE brand_id = $1 ORDER BY host", [c.brand.id])).catch(() => []);
    if (own.length && !own.some((a) => a.host === host)) redirect(`https://${own[0]!.host}/`);
  }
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
