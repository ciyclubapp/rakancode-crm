"use server";
// Team actions. The rules (who may do what, package limits) live in @rakancode/core; these only read
// the forms and pass the person's access along.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import {
  withBrand, invite, revokeInvitation, newInvitationLink, setRoles, updateMember, removeMember, renameRole, saveCustomRole,
  TeamError, LimitReached, type RoleGrant, type Tx,
} from "@rakancode/core";
import { database } from "@/lib/db";
import { requireWritableContext as requireContext, ReadOnlyBrand, type AppContext } from "@/lib/context";
import { sendMail } from "@/lib/mail";
import { appEnv } from "@/lib/env";
import { invitationEmail } from "@/lib/emails";
import { partnerEmailBrand, RAKANCODE_EMAIL } from "@/lib/emailBrand";

export interface InviteResult { ok: boolean; message?: string; url?: string; whatsapp?: string; name?: string; emailedTo?: string; emailFailed?: boolean }

/** Emails the invitation; a failure doesn't stop the invite (the link and WhatsApp still work). */
async function emailInvite(c: AppContext, to: string, name: string, url: string): Promise<Pick<InviteResult, "emailedTo" | "emailFailed">> {
  try {
    // Brands with their own branding send in their own name; Starter brands send as Rakancode.
    const own = c.packageFeatures.includes("own_branding");
    const brand = own ? partnerEmailBrand({ name: c.brand.name, logoPath: c.brand.logo, accentColor: c.brand.accentColor, brandId: c.brand.id }, new URL(url).origin) : RAKANCODE_EMAIL;
    const e = invitationEmail(brand, name, c.brand.name, c.displayName, url);
    await sendMail({ to, toName: name, subject: e.subject, html: e.html, text: e.text, category: "invitation", fromName: brand.fromName, brandId: brand.brandId });
    return { emailedTo: to };
  } catch (err) {
    console.error("invitation email failed", err instanceof Error ? err.message : String(err));
    return { emailFailed: true };
  }
}

async function scoped<T>(fn: (tx: Tx, c: AppContext) => Promise<T>): Promise<T> {
  const c = await requireContext();
  return withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => fn(tx, c));
}

/** Where invitation links point: the brand's own web address if it has one, else this address. */
async function base(c?: AppContext): Promise<string> {
  if (c && c.packageFeatures.includes("own_web_address")) {
    const own = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) =>
      tx.query<{ host: string }>("SELECT host FROM brand_web_addresses WHERE brand_id = $1 ORDER BY (host LIKE '%staging%') = $2 DESC, host LIMIT 1", [c.brand.id, /staging/.test(appEnv().APP_URL ?? "")]));
    if (own[0]) return `${own[0].host.endsWith(".localhost") ? "http" : "https"}://${own[0].host}${own[0].host.endsWith(".localhost") ? ":3000" : ""}`;
  }
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = host?.startsWith("localhost") ? "http" : "https";
  return host ? `${proto}://${host}` : "";
}

function messageOf(e: unknown): string {
  if (e instanceof TeamError || e instanceof ReadOnlyBrand) return e.message;
  if (e instanceof LimitReached) return `Your package allows ${e.max} people (open invitations count). Upgrade to add more.`;
  throw e;
}

/**
 * Roles from the form: role_<id> = on, and one or more scope_<id> = "brand" | "pipeline:<id>" |
 * "unit:<id>" | "country:<code>" (several branches give the same role in each of them).
 */
function readRoles(form: FormData): RoleGrant[] {
  const out: RoleGrant[] = [];
  for (const [k, v] of form.entries()) {
    if (!k.startsWith("role_") || v !== "on") continue;
    const role = k.slice(5);
    const scopes = form.getAll(`scope_${role}`).map(String);
    if (!scopes.length) throw new TeamError("Tick at least one branch for each branch role.");
    for (const scope of new Set(scopes)) {
      const [type, id] = scope.includes(":") ? scope.split(":", 2) as [string, string] : ["brand", ""];
      out.push({ role, scopeType: type as RoleGrant["scopeType"], scopeId: type === "brand" ? null : id });
    }
  }
  return out;
}

function inviteText(brand: string, name: string, url: string) {
  return `Hi ${name.split(" ")[0]}, you're invited to join the ${brand} team. Open this link to set up your account (valid for 14 days): ${url}`;
}

export async function inviteAction(_prev: InviteResult | null, form: FormData): Promise<InviteResult> {
  try {
    return await scoped(async (tx, c) => {
      const fullName = String(form.get("full_name") ?? "");
      const { token, invitationId } = await invite(tx, c.brand.id, {
        fullName, email: String(form.get("email") ?? ""),
        mobile: String(form.get("mobile") ?? ""), mobileCallingCode: String(form.get("mobile_code") ?? "60"),
        roles: readRoles(form), canSeePrices: form.get("can_see_prices") === "on",
        endsOn: String(form.get("ends_on") ?? "") || null, staffId: String(form.get("staff_id") ?? "") || null,
      }, c.access);
      const url = `${await base(c)}/join/${token}`;
      const inv = (await tx.query<{ mobile: string; email: string }>("SELECT mobile, email FROM invitations WHERE id = $1", [invitationId]))[0]!;
      revalidatePath("/team");
      return { ok: true, url, name: fullName, whatsapp: `https://wa.me/${inv.mobile}?text=${encodeURIComponent(inviteText(c.brand.name, fullName, url))}`,
        ...(await emailInvite(c, inv.email, fullName, url)) };
    });
  } catch (e) {
    return { ok: false, message: messageOf(e) };
  }
}

export async function newLinkAction(invitationId: string): Promise<InviteResult> {
  try {
    return await scoped(async (tx, c) => {
      const token = await newInvitationLink(tx, c.brand.id, invitationId, c.access);
      const inv = (await tx.query<{ full_name: string; mobile: string; email: string }>("SELECT full_name, mobile, email FROM invitations WHERE id = $1", [invitationId]))[0]!;
      const url = `${await base(c)}/join/${token}`;
      revalidatePath("/team");
      return { ok: true, url, name: inv.full_name, whatsapp: `https://wa.me/${inv.mobile}?text=${encodeURIComponent(inviteText(c.brand.name, inv.full_name, url))}`,
        ...(await emailInvite(c, inv.email, inv.full_name, url)) };
    });
  } catch (e) {
    return { ok: false, message: messageOf(e) };
  }
}

export async function revokeAction(invitationId: string): Promise<void> {
  await scoped((tx, c) => revokeInvitation(tx, c.brand.id, invitationId, c.access)).catch(messageOf);
  revalidatePath("/team");
}

export async function saveMemberAction(membershipId: string, _prev: InviteResult | null, form: FormData): Promise<InviteResult> {
  try {
    await scoped(async (tx, c) => {
      const roles = readRoles(form);
      if (form.get("edit_roles") === "1") await setRoles(tx, c.brand.id, membershipId, roles, String(form.get("ends_on") ?? "") || null, c.access);
      await updateMember(tx, c.brand.id, membershipId, {
        fullName: String(form.get("full_name") ?? ""), mobile: String(form.get("mobile") ?? ""), mobileCallingCode: String(form.get("mobile_code") ?? "60"),
        availableForLeads: form.get("available_for_leads") === "on",
        ...(form.get("prices_editable") === "1" ? { canSeePrices: form.get("can_see_prices") === "on" } : {}),
      }, c.access);
    });
    revalidatePath("/team");
    revalidatePath(`/team/${membershipId}`);
    return { ok: true, message: "Saved." };
  } catch (e) {
    return { ok: false, message: messageOf(e) };
  }
}

export async function removeMemberAction(membershipId: string): Promise<InviteResult> {
  let moved = 0;
  try {
    moved = (await scoped((tx, c) => removeMember(tx, c.brand.id, membershipId, c.access))).leadsMoved;
  } catch (e) {
    return { ok: false, message: messageOf(e) };
  }
  revalidatePath("/team");
  redirect(`/team?removed=${moved}`);
}

export async function renameRoleAction(roleId: string, form: FormData): Promise<void> {
  let error = "";
  await scoped((tx, c) => renameRole(tx, c.brand.id, roleId, String(form.get("label") ?? ""), c.access)).catch((e) => { error = messageOf(e); });
  revalidatePath("/team/roles");
  if (error) redirect(`/team/roles?error=${encodeURIComponent(error)}`);
}

export async function saveRoleAction(_prev: InviteResult | null, form: FormData): Promise<InviteResult> {
  try {
    await scoped((tx, c) => saveCustomRole(tx, c.brand.id, {
      id: String(form.get("id") ?? "") || null, name: String(form.get("name") ?? ""), description: String(form.get("description") ?? ""),
      permissions: form.getAll("permission").map(String),
    }, c.access));
    revalidatePath("/team/roles");
    return { ok: true, message: "Role saved." };
  } catch (e) {
    return { ok: false, message: messageOf(e) };
  }
}
