"use server";
import { revalidatePath } from "next/cache";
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
