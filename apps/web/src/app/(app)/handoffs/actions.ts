"use server";
// Hand-offs: take, done, pass to a branch, and the brand's hand-off settings (decision 0010).
import { revalidatePath } from "next/cache";
import { withBrand, takeHandoff, closeHandoff, handToBranch, saveHandoffSettings, giveChoices, giveLead, HandoffError, type GiveChoice } from "@rakancode/core";
import { requireContext } from "@/lib/context";
import { database } from "@/lib/db";
import { requireWritableContext, ReadOnlyBrand } from "@/lib/context";
import { sendHandoffAlerts } from "@/lib/handoffAlerts";

type Result = { ok: boolean; message?: string };
const ID = /^[0-9a-f-]{36}$/;

async function run(fn: (c: Awaited<ReturnType<typeof requireWritableContext>>) => Promise<string | void>, paths: string[]): Promise<Result> {
  let c;
  try { c = await requireWritableContext(); } catch (e) { if (e instanceof ReadOnlyBrand) return { ok: false, message: e.message }; throw e; }
  try {
    const message = await fn(c);
    for (const p of paths) revalidatePath(p);
    return { ok: true, message: message || undefined };
  } catch (e) {
    if (e instanceof HandoffError) return { ok: false, message: e.message };
    throw e;
  }
}

export async function takeHandoffAction(id: string): Promise<Result> {
  if (!ID.test(id)) return { ok: false, message: "Hand-off not found." };
  return run((c) => withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => takeHandoff(tx, c.access, c.allCountries, id)), ["/handoffs"]);
}

export async function doneHandoffAction(id: string): Promise<Result> {
  if (!ID.test(id)) return { ok: false, message: "Hand-off not found." };
  return run((c) => withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => closeHandoff(tx, c.access, c.allCountries, id)), ["/handoffs"]);
}

export async function handToBranchAction(leadId: string, unitId: string, reason: string): Promise<Result> {
  if (!ID.test(leadId) || !ID.test(unitId)) return { ok: false, message: "Choose a branch." };
  return run(async (c) => {
    if (!c.packageFeatures.includes("handoff_timer")) throw new HandoffError("Passing leads to branches comes with the Network and Global packages.");
    const a = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => handToBranch(tx, c.access, c.allCountries, leadId, unitId, String(reason ?? "").slice(0, 200)));
    await sendHandoffAlerts([a]);
    return `Passed to ${a.unitName}. They have ${a.minutes} minutes to take it.`;
  }, [`/leads/${leadId}`, "/handoffs"]);
}

export async function saveHandoffSettingsAction(minutes: number, email: boolean, whatsapp: boolean): Promise<Result> {
  return run((c) => withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => saveHandoffSettings(tx, c.access, { minutes: Math.round(Number(minutes)), email: !!email, whatsapp: !!whatsapp })), ["/settings"]);
}

/** People this lead can be given to (and where it moves for them). */
export async function giveChoicesAction(leadId: string): Promise<GiveChoice[]> {
  if (!ID.test(leadId)) return [];
  const c = await requireContext();
  return withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => giveChoices(tx, c.access, c.allCountries, leadId));
}

export async function giveLeadAction(leadId: string, membershipId: string, pipelineId: string | null, note: string): Promise<Result> {
  if (!ID.test(leadId) || !ID.test(membershipId) || (pipelineId && !ID.test(pipelineId))) return { ok: false, message: "Choose a person." };
  return run(async (c) => {
    const a = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => giveLead(tx, c.access, c.allCountries, leadId, membershipId, pipelineId, String(note ?? "").slice(0, 200)));
    await sendHandoffAlerts([a]);
    return `Given to ${a.recipients[0]?.name ?? "them"}. They've been alerted.`;
  }, [`/leads/${leadId}`, "/handoffs", "/inbox"]);
}
