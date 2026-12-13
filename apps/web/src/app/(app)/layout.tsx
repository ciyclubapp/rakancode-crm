import type { ReactNode } from "react";
import { requireContext } from "@/lib/context";
import { Shell } from "@/components/Shell";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const c = await requireContext();
  return (
    <Shell brandName={c.brand.name} brandId={c.brand.id} brands={c.brands} menus={c.menus}
      userName={c.displayName} photo={c.photo} staffId={c.staffId} theme={c.theme} collapsed={c.menuCollapsed}>
      {children}
    </Shell>
  );
}
