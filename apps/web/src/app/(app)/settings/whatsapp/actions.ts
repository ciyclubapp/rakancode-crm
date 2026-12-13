"use server";
// The brand's own WhatsApp numbers (decision 0009, "Who connects numbers"): people with "Manage WhatsApp
// numbers" add numbers to link by QR, link and unlink them. Every action is in the brand's audit log.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { withBrand, brandAddLinkedNumber, brandLinkedNumber, ChannelError, GatewayError, type LinkMethod } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireContext, requireWritableContext, ReadOnlyBrand } from "@/lib/context";
import { gatewayApi } from "@/lib/gateway";
import { statusFrom, type LinkStatus } from "@/lib/linkStatus";

const NO_GATEWAY = "Linking by QR isn't switched on on this server yet.";

type AddResult = { message?: string; values?: Record<string, string> };

export async function addLinkedNumberAction(_prev: AddResult | null, form: FormData): Promise<AddResult> {
  const values = Object.fromEntries(["display_name", "phone", "pipeline", "risk"].map((k) => [k, String(form.get(k) ?? "")]));
  const r = await addLinked(form);
  return r ? { ...r, values } : {};
}

async function addLinked(form: FormData): Promise<{ message?: string } | null> {
  let c;
  try { c = await requireWritableContext(); } catch (e) { if (e instanceof ReadOnlyBrand) return { message: e.message }; throw e; }
  if (form.get("risk") !== "on") return { message: "Tick the box to confirm you accept the risk of linking by QR." };
  const v = (k: string) => String(form.get(k) ?? "").trim();
  let id: string;
  try {
    id = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) =>
      brandAddLinkedNumber(tx, c.access, { displayName: v("display_name") || "WhatsApp", phone: v("phone"), pipelineKey: v("pipeline") || null }));
  } catch (e) {
    if (e instanceof ChannelError) return { message: e.message };
    if (e instanceof Error && /never be linked/.test(e.message)) return { message: "This number must never be linked by QR." };
    throw e;
  }
  revalidatePath("/settings");
  redirect(`/settings/whatsapp/${id}`);
}

export async function brandStartLinkAction(accountId: string, _prev: LinkStatus | null, form: FormData): Promise<LinkStatus> {
  let c;
  try { c = await requireWritableContext(); } catch (e) { if (e instanceof ReadOnlyBrand) return { ok: false, message: e.message }; throw e; }
  const gw = gatewayApi();
  if (!gw) return { ok: false, message: NO_GATEWAY };
  const method: LinkMethod = form.get("method") === "code" ? "code" : "qr";
  try {
    const row = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => brandLinkedNumber(tx, c.access, accountId, "link"));
    return statusFrom(await gw.link(accountId, row.phone, method));
  } catch (e) {
    if (e instanceof ChannelError || e instanceof GatewayError) return { ok: false, message: e.message };
    throw e;
  }
}

export async function brandLinkStatusAction(accountId: string): Promise<LinkStatus> {
  const c = await requireContext();
  let row;
  try {
    row = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => brandLinkedNumber(tx, c.access, accountId, "view"));
  } catch (e) {
    if (e instanceof ChannelError) return { ok: false, message: e.message };
    throw e;
  }
  const gw = gatewayApi();
  if (!gw) return { ok: true, state: row.link_state ?? "unlinked", detail: row.link_detail ?? undefined };
  try { return await statusFrom(await gw.view(accountId)); }
  catch (e) { return { ok: false, state: row.link_state ?? "unlinked", message: e instanceof Error ? e.message : "The gateway isn't reachable." }; }
}

export async function brandUnlinkAction(accountId: string, _prev: LinkStatus | null, _form: FormData): Promise<LinkStatus> {
  let c;
  try { c = await requireWritableContext(); } catch (e) { if (e instanceof ReadOnlyBrand) return { ok: false, message: e.message }; throw e; }
  const gw = gatewayApi();
  if (!gw) return { ok: false, message: NO_GATEWAY };
  try {
    await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => brandLinkedNumber(tx, c.access, accountId, "unlink"));
    await gw.unlink(accountId);
  } catch (e) {
    if (e instanceof ChannelError || e instanceof GatewayError) return { ok: false, message: e.message };
    throw e;
  }
  revalidatePath("/settings");
  return { ok: true, state: "unlinked", message: "Unlinked. The phone no longer lists this device." };
}
