"use server";
import { revalidatePath } from "next/cache";
import { withBrand, saveLeadClock, LeadClockError, type LeadClockInput } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireWritableContext, ReadOnlyBrand } from "@/lib/context";

export async function saveLeadClockAction(input: LeadClockInput): Promise<{ ok: boolean; message?: string }> {
  let c;
  try { c = await requireWritableContext(); } catch (e) { if (e instanceof ReadOnlyBrand) return { ok: false, message: e.message }; throw e; }
  if (!Array.isArray(input?.workDays) || !Array.isArray(input.holidays)) return { ok: false, message: "Couldn't save." };
  try {
    await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => saveLeadClock(tx, c.access, {
      lateHours: input.lateHours, workStart: input.workStart, workEnd: input.workEnd, workDays: input.workDays,
      holidays: input.holidays.map((h) => ({ day: String(h?.day), name: String(h?.name ?? "") })),
    }));
  } catch (e) {
    if (e instanceof LeadClockError) return { ok: false, message: e.message };
    throw e;
  }
  revalidatePath("/", "layout");
  return { ok: true };
}
