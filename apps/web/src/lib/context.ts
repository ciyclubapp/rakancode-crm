// Who is signed in, which brand they are working in, and what they may see there.
import { headers, cookies } from "next/headers";
import { redirect } from "next/navigation";
import { withBrand, loadAccess, brandPackage, effectiveMenus, visibleCountries, type MenuKey } from "@rakancode/core";
import { auth } from "./auth";
import { database } from "./db";

export interface BrandSummary { id: string; name: string; slug: string }
export interface AppContext {
  user: { id: string; name: string; email: string };
  brands: BrandSummary[];
  brand: BrandSummary & { packageId: string };
  isOwner: boolean;
  staffId: string | null;
  menus: Record<MenuKey, boolean>;
  countries: string[];
  theme: "light" | "warm" | "dark";
  menuCollapsed: boolean;
}

export function todayInMalaysia(d = new Date()): string {
  return new Date(d.getTime() + 8 * 3600_000).toISOString().slice(0, 10);
}

export async function requireContext(): Promise<AppContext> {
  const session = await auth().api.getSession({ headers: await headers() });
  if (!session) redirect("/sign-in");
  const user = { id: session.user.id, name: session.user.name, email: session.user.email };
  const db = database();
  const jar = await cookies();

  const brands = await withBrand(db, { userId: user.id }, (tx) =>
    tx.query<BrandSummary>("SELECT id, name, slug FROM brands ORDER BY name"));
  if (!brands.length) redirect("/sign-up?step=brand");
  const chosen = brands.find((b) => b.id === jar.get("rc_brand")?.value) ?? brands[0]!;

  return withBrand(db, { brandId: chosen.id, userId: user.id }, async (tx) => {
    const access = await loadAccess(tx, chosen.id, user.id, todayInMalaysia());
    if (!access) redirect("/sign-in");
    const pkg = await brandPackage(tx, chosen.id);
    const overrides = await tx.query<{ menu: string; enabled: boolean }>("SELECT menu, enabled FROM menu_settings WHERE level = 'brand'");
    const all = (await tx.query<{ code: string }>("SELECT code FROM countries WHERE status <> 'closed' ORDER BY code")).map((c) => c.code);
    const theme = jar.get("rc_theme")?.value;
    return {
      user, brands, brand: { ...chosen, packageId: pkg.id },
      isOwner: access.isOwner, staffId: access.staffId,
      menus: effectiveMenus(pkg.features, { brand: Object.fromEntries(overrides.map((o) => [o.menu, o.enabled])) }),
      countries: visibleCountries(access, all),
      theme: theme === "warm" || theme === "dark" ? theme : "light",
      menuCollapsed: jar.get("rc_menu")?.value === "collapsed",
    };
  });
}
