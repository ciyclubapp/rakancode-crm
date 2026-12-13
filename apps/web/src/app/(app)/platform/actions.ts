"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { addLinkedNumber, linkedNumberAction, linkedNumberForConsole, GatewayError, type LinkMethod } from "@rakancode/core";
import { gatewayApi } from "@/lib/gateway";
import { openBrand, changePackage, changeStatus, connectNumber, setNumberStatus, ChannelError, addWebAddress, removeWebAddress, WebAddressError, platformBranchAction, BranchError, type BrandDetail } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireMaster } from "@/lib/master";

export interface PlatformResult { ok: boolean; message?: string; detail?: BrandDetail }

function reasonOf(form: FormData): string {
  return String(form.get("reason") ?? "").trim();
}

export async function openBrandAction(brandId: string, _prev: PlatformResult | null, form: FormData): Promise<PlatformResult> {
  const c = await requireMaster();
  const reason = reasonOf(form);
  if (reason.length < 3) return { ok: false, message: "Write why you're opening this brand (it's kept in your private visit log)." };
  return { ok: true, detail: await openBrand(database(), c.user.id, brandId, reason) };
}

export async function changePackageAction(brandId: string, _prev: PlatformResult | null, form: FormData): Promise<PlatformResult> {
  const c = await requireMaster();
  const reason = reasonOf(form);
  if (reason.length < 3) return { ok: false, message: "Write a reason for the change." };
  const r = await changePackage(database(), c.user.id, brandId, String(form.get("package") ?? ""), reason);
  revalidatePath("/platform"); revalidatePath(`/platform/brands/${brandId}`);
  return { ok: true, message: r.over.length ? `Package changed. The brand is over its new limits (${r.over.join("; ")}): it keeps working but can't add more until it's back within them.` : "Package changed." };
}

export async function changeStatusAction(brandId: string, _prev: PlatformResult | null, form: FormData): Promise<PlatformResult> {
  const c = await requireMaster();
  const reason = reasonOf(form);
  if (reason.length < 3) return { ok: false, message: "Write a reason for the change." };
  await changeStatus(database(), c.user.id, brandId, String(form.get("status") ?? "") as "active" | "read_only" | "closed", reason);
  revalidatePath("/platform"); revalidatePath(`/platform/brands/${brandId}`);
  return { ok: true, message: "Status changed." };
}

export async function connectNumberAction(brandId: string, _prev: PlatformResult | null, form: FormData): Promise<PlatformResult> {
  const c = await requireMaster();
  const reason = reasonOf(form);
  if (reason.length < 3) return { ok: false, message: "Write a reason (e.g. connect the test number)." };
  const v = (k: string) => String(form.get(k) ?? "").trim();
  try {
    await connectNumber(database(), c.user.id, brandId, {
      displayName: v("display_name") || "WhatsApp", phone: v("phone"), phoneNumberId: v("phone_number_id").replace(/\s/g, ""),
      wabaId: v("waba_id").replace(/\s/g, ""), pipelineKey: v("pipeline") || null,
    }, reason);
  } catch (e) {
    if (e instanceof ChannelError) return { ok: false, message: e.message };
    if (e instanceof Error && /duplicate key/.test(e.message)) return { ok: false, message: "That phone number ID is already connected to a brand." };
    throw e;
  }
  revalidatePath(`/platform/brands/${brandId}`);
  return { ok: true, message: "Number connected. Messages to it now arrive in this brand's Inbox." };
}

export async function numberStatusAction(brandId: string, channelAccountId: string, _prev: PlatformResult | null, form: FormData): Promise<PlatformResult> {
  const c = await requireMaster();
  const reason = reasonOf(form);
  if (reason.length < 3) return { ok: false, message: "Write a reason." };
  await setNumberStatus(database(), c.user.id, brandId, channelAccountId, String(form.get("status") ?? "") as "active", reason);
  revalidatePath(`/platform/brands/${brandId}`);
  return { ok: true, message: "Saved." };
}

export async function addWebAddressAction(brandId: string, _prev: PlatformResult | null, form: FormData): Promise<PlatformResult> {
  const c = await requireMaster();
  const reason = reasonOf(form);
  if (reason.length < 3) return { ok: false, message: "Write a reason." };
  try {
    const host = await addWebAddress(database(), c.user.id, brandId, String(form.get("host") ?? ""), reason);
    revalidatePath(`/platform/brands/${brandId}`);
    return { ok: true, message: `Added ${host}. It must also point at this app in Cloudflare.` };
  } catch (e) {
    if (e instanceof WebAddressError) return { ok: false, message: e.message };
    throw e;
  }
}

export async function removeWebAddressAction(brandId: string, host: string, _prev: PlatformResult | null, form: FormData): Promise<PlatformResult> {
  const c = await requireMaster();
  const reason = reasonOf(form);
  if (reason.length < 3) return { ok: false, message: "Write a reason." };
  await removeWebAddress(database(), c.user.id, brandId, host, reason);
  revalidatePath(`/platform/brands/${brandId}`);
  return { ok: true, message: "Removed." };
}

export async function branchAction(brandId: string, unitId: string, what: "suspend" | "resume" | "delete", _prev: PlatformResult | null, form: FormData): Promise<PlatformResult> {
  const c = await requireMaster();
  const reason = reasonOf(form);
  if (reason.length < 3) return { ok: false, message: "Write a reason." };
  try {
    await platformBranchAction(database(), c.user.id, brandId, unitId, what, reason);
  } catch (e) {
    if (e instanceof BranchError) return { ok: false, message: e.message };
    throw e;
  }
  revalidatePath(`/platform/brands/${brandId}`);
  return { ok: true, message: what === "delete" ? "Deleted." : what === "suspend" ? "Suspended." : "Resumed." };
}

// ---------------------------------------------------------------- numbers linked by QR (decision 0009)
export async function addLinkedNumberAction(brandId: string, _prev: PlatformResult | null, form: FormData): Promise<PlatformResult> {
  const c = await requireMaster();
  const reason = reasonOf(form);
  if (reason.length < 3) return { ok: false, message: "Write a reason (e.g. move the licensing number from Wabot)." };
  if (form.get("risk") !== "on") return { ok: false, message: "Tick the box to confirm the brand accepts the risk of linking by QR." };
  const v = (k: string) => String(form.get(k) ?? "").trim();
  let id: string;
  try {
    id = await addLinkedNumber(database(), c.user.id, brandId, { displayName: v("display_name") || "WhatsApp", phone: v("phone"), pipelineKey: v("pipeline") || null }, reason);
  } catch (e) {
    if (e instanceof ChannelError) return { ok: false, message: e.message };
    if (e instanceof Error && /never be linked/.test(e.message)) return { ok: false, message: "This number must never be linked by QR." };
    throw e;
  }
  revalidatePath(`/platform/brands/${brandId}`);
  redirect(`/platform/brands/${brandId}/link/${id}`);
}

export interface LinkStatus { ok: boolean; message?: string; state?: string; detail?: string; qrSvg?: string; pairCode?: string; jid?: string }

async function statusFrom(view: { state: string; qr?: string; pair_code?: string; detail?: string; jid?: string } | null): Promise<LinkStatus> {
  if (!view) return { ok: true, state: "unlinked" };
  return {
    ok: true, state: view.state, detail: view.detail, jid: view.jid, pairCode: view.pair_code,
    qrSvg: view.qr ? await QRCode.toString(view.qr, { type: "svg", margin: 1, errorCorrectionLevel: "M" }) : undefined,
  };
}

/** Start linking: the gateway gets ready and returns a QR (or an 8-character code) for that phone. Logged. */
export async function startLinkAction(brandId: string, accountId: string, _prev: LinkStatus | null, form: FormData): Promise<LinkStatus> {
  const c = await requireMaster();
  const reason = reasonOf(form);
  if (reason.length < 3) return { ok: false, message: "Write a reason (e.g. link the licensing number)." };
  const method: LinkMethod = form.get("method") === "code" ? "code" : "qr";
  const gw = gatewayApi();
  if (!gw) return { ok: false, message: "The WhatsApp gateway isn't set up on this server yet (GATEWAY_SECRET and the container)." };
  try {
    const view = await linkedNumberAction(database(), c.user.id, brandId, accountId, "link", reason, (row) => gw.link(accountId, row.phone, method));
    return statusFrom(view);
  } catch (e) {
    if (e instanceof ChannelError || e instanceof GatewayError) return { ok: false, message: e.message };
    throw e;
  }
}

/** Polled every few seconds while the linking page is open: the gateway's state and current QR. */
export async function linkStatusAction(brandId: string, accountId: string): Promise<LinkStatus> {
  const c = await requireMaster();
  const row = await linkedNumberForConsole(database(), c.user.id, brandId, accountId);
  if (!row) return { ok: false, message: "Number not found." };
  const gw = gatewayApi();
  if (!gw) return { ok: true, state: row.link_state ?? "unlinked", detail: row.link_detail ?? undefined };
  try {
    return await statusFrom(await gw.view(accountId));
  } catch (e) {
    return { ok: false, state: row.link_state ?? "unlinked", message: e instanceof Error ? e.message : "The gateway isn't reachable." };
  }
}

/** Unlink: logs the device out on WhatsApp and forgets its keys. Logged. */
export async function unlinkAction(brandId: string, accountId: string, _prev: LinkStatus | null, form: FormData): Promise<LinkStatus> {
  const c = await requireMaster();
  const reason = reasonOf(form);
  if (reason.length < 3) return { ok: false, message: "Write a reason to unlink." };
  const gw = gatewayApi();
  if (!gw) return { ok: false, message: "The WhatsApp gateway isn't set up on this server yet." };
  try {
    await linkedNumberAction(database(), c.user.id, brandId, accountId, "unlink", reason, () => gw.unlink(accountId));
  } catch (e) {
    if (e instanceof ChannelError || e instanceof GatewayError) return { ok: false, message: e.message };
    throw e;
  }
  revalidatePath(`/platform/brands/${brandId}`);
  return { ok: true, state: "unlinked", message: "Unlinked. The phone no longer lists this device." };
}
