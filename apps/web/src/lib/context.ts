// Who is signed in, which brand they are working in, and what they may see there.
import { headers, cookies } from "next/headers";
import { redirect } from "next/navigation";
import { withBrand, loadAccess, brandPackage, effectiveMenus, visibleCountries, can, type MenuKey, type AccessContext } from "@rakancode/core";
import { auth } from "./auth";
import { database } from "./db";
import { hostBrand } from "./hostBrand";
import { brandImageUrl } from "@rakancode/core/accent";

export interface BrandSummary { id: string; name: string; slug: string; status: string }
export interface AppContext {
  user: { id: string; name: string; email: string };
  brands: BrandSummary[];
  brand: BrandSummary & { packageId: string; logo: string | null; accentColor: string | null; favicon: string | null; headerStyle: "both" | "logo" | "name"; nameFont: string | null; nameColor: string | null };
  isOwner: boolean;
  staffId: string | null;
  menus: Record<MenuKey, boolean>;
  /** Countries this person works in. */
  countries: string[];
  /** Every open country of the brand (for queries that narrow by role). */
  allCountries: string[];
  access: AccessContext;
  packageFeatures: string[];
  /** Name and photo as set in this brand (falls back to the sign-in name). */
  displayName: string;
  photo: string | null;
  theme: "light" | "warm" | "dark";
  /** The platform owner set this brand to read-only: people can look but not change anything. */
  readOnly: boolean;
  /** Signed in as the platform's Master Admin. */
  isMaster: boolean;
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
    tx.query<BrandSummary>("SELECT id, name, slug, status FROM brands WHERE status <> 'closed' ORDER BY name"));
  if (!brands.length) {
    // Someone removed from every team sees that, not the "name your workspace" step of a new sign-up.
    const past = await withBrand(db, { userId: user.id }, (tx) => tx.query("SELECT 1 FROM memberships WHERE user_id = $1 LIMIT 1", [user.id]));
    redirect(past.length ? "/no-team" : "/sign-up?step=brand");
  }
  // On a brand's own address (e.g. crm.ciyclub.app) that brand opens, if this person belongs to it.
  const onHost = await hostBrand();
  const chosen = brands.find((b) => b.id === onHost?.brandId) ?? brands.find((b) => b.id === jar.get("rc_brand")?.value) ?? brands[0]!;

  return withBrand(db, { brandId: chosen.id, userId: user.id }, async (tx) => {
    const access = await loadAccess(tx, chosen.id, user.id, todayInMalaysia());
    if (!access) redirect("/sign-in");
    const pkg = await brandPackage(tx, chosen.id);
    const me = (await tx.query<{ full_name: string | null; photo: string | null }>("SELECT full_name, photo FROM memberships WHERE id = $1", [access.membershipId]))[0];
    const overrides = await tx.query<{ menu: string; enabled: boolean }>("SELECT menu, enabled FROM menu_settings WHERE level = 'brand'");
    const all = (await tx.query<{ code: string }>("SELECT code FROM countries WHERE status <> 'closed' ORDER BY code")).map((c) => c.code);
    const theme = jar.get("rc_theme")?.value;
    // Images are served from /api/brand/...; only short versions are read here, not the images.
    const look = (await tx.query<{ logo_v: string | null; accent_color: string | null; favicon_v: string | null; header_style: "both" | "logo" | "name"; name_font: string | null; name_color: string | null }>(
      "SELECT left(md5(logo), 10) AS logo_v, accent_color, left(md5(favicon), 10) AS favicon_v, header_style, name_font, name_color FROM brands WHERE id = $1", [chosen.id]))[0];
    return {
      user, brands, brand: { ...chosen, packageId: pkg.id, logo: brandImageUrl(chosen.id, "logo", look?.logo_v ?? null), accentColor: look?.accent_color ?? null, favicon: brandImageUrl(chosen.id, "favicon", look?.favicon_v ?? look?.logo_v ?? null), headerStyle: look?.header_style ?? "both", nameFont: look?.name_font ?? null, nameColor: look?.name_color ?? null },
      isOwner: access.isOwner, staffId: access.staffId,
      menus: effectiveMenus(pkg.features, { brand: Object.fromEntries(overrides.map((o) => [o.menu, o.enabled])) }),
      countries: visibleCountries(access, all),
      allCountries: all, access, packageFeatures: pkg.features,
      displayName: me?.full_name || user.name, photo: me?.photo ?? null,
      readOnly: chosen.status === "read_only",
      isMaster: (await tx.query<{ ok: boolean }>("SELECT platform_role = 'master' AS ok FROM users WHERE id = $1", [user.id]))[0]?.ok ?? false,
      theme: theme === "warm" || theme === "dark" ? theme : "light",
      menuCollapsed: jar.get("rc_menu")?.value === "collapsed",
    };
  });
}

/** May this person do `permission` (optionally for a country, branch or pipeline)? */
export function allowed(c: AppContext, permission: string, target?: { country?: string; unit?: string; pipeline?: string }): boolean {
  return can(c.access, permission, target);
}

/**
 * Whether someone holds a permission anywhere (whole brand, a country, a pipeline or a branch). For showing a
 * button or page; the action itself then checks the permission against the exact lead.
 */
export function allowedAnywhere(c: AppContext, permission: string): boolean {
  if (c.access.isOwner || c.access.isSuperAdmin) return true;
  if (permission === "prices.see" && c.access.canSeePrices) return true;
  return c.access.grants.some((g) => g.permissions.includes(permission) || g.permissions.includes("*"));
}

/** A permission for one lead: its country, pipeline and branch. */
export function allowedForLead(c: AppContext, permission: string, lead: { country_code: string; pipeline_id: string; unit_id?: string | null }): boolean {
  return can(c.access, permission, { country: lead.country_code, pipeline: lead.pipeline_id, unit: lead.unit_id ?? undefined });
}

export class ReadOnlyBrand extends Error {
  constructor() { super("This account is read-only for now. Please contact your account owner."); }
}

/** Every action that changes something calls this first. */
export function assertWritable(c: AppContext): void {
  if (c.readOnly) throw new ReadOnlyBrand();
}

/** For actions that change something: the context, refused for read-only brands. */
export async function requireWritableContext(): Promise<AppContext> {
  const c = await requireContext();
  assertWritable(c);
  return c;
}
