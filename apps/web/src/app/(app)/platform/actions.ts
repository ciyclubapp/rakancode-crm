"use server";
import { revalidatePath } from "next/cache";
import { openBrand, changePackage, changeStatus, type BrandDetail } from "@rakancode/core";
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
