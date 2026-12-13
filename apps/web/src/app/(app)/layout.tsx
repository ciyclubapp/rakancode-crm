import type { ReactNode } from "react";
import { requireContext } from "@/lib/context";
import { Shell } from "@/components/Shell";
import { BrandColours } from "@/components/BrandColours";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const c = await requireContext();
  return { title: `${c.brand.name} · CRM` };
}

export default async function AppLayout({ children }: { children: ReactNode }) {
  const c = await requireContext();
  return (
    <>
    <BrandColours accent={c.brand.accentColor} />
    <Shell brandName={c.brand.name} brandLogo={c.brand.logo} showCredit={!c.packageFeatures.includes("own_branding")} brandId={c.brand.id} brands={c.brands} menus={c.menus}
      userName={c.displayName} photo={c.photo} isMaster={c.isMaster} staffId={c.staffId} theme={c.theme} collapsed={c.menuCollapsed}>
      {c.readOnly ? <p role="status" className="card" style={{ margin: "0 0 14px", background: "var(--hero)" }}>This account is read-only for now: you can look, but changes are paused. New leads still arrive. Please contact your account owner.</p> : null}
      {children}
    </Shell>
    </>
  );
}
