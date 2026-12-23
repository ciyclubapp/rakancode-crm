"use server";
import { revalidatePath } from "next/cache";
import { withBrand, setLeadOwner } from "@rakancode/core";
import { database } from "@/lib/db";
import { allowed, requireWritableContext, ReadOnlyBrand } from "@/lib/context";

export async function setLeadOwnerAction(pipelineId: string, membershipId: string | null): Promise<{ ok: boolean; message?: string }> {
  let c;
  try { c = await requireWritableContext(); } catch (e) { if (e instanceof ReadOnlyBrand) return { ok: false, message: e.message }; throw e; }
  if (!allowed(c, "settings.manage")) return { ok: false, message: "You can't change this setting." };
  await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) =>
    setLeadOwner(tx, c.brand.id, String(pipelineId), membershipId ? String(membershipId) : null, { type: "user", id: c.user.id }));
  revalidatePath("/settings");
  return { ok: true };
}
