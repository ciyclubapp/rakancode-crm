"use server";
// Mika's actions: draft a reply, read a lead again, answer a question, save instructions, brief on/off.
// The AI model is called outside any database transaction (inside the core functions).
import { revalidatePath } from "next/cache";
import { withBrand, mikaDraft, refreshLeadInsight, askMikaInsights, saveMikaInstructions, setChatMika, setMikaChatLimit, setFirstContact, ChannelError, MikaUnavailable, type InsightAskResult } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireContext, requireWritableContext, ReadOnlyBrand, allowed } from "@/lib/context";
import { mikaAi, MIKA_NOT_READY } from "@/lib/ai";

export type MikaReply = { ok: true; text: string } | { ok: false; message: string };

export async function draftReplyAction(conversationId: string): Promise<MikaReply> {
  let c;
  try { c = await requireWritableContext(); } catch (e) { if (e instanceof ReadOnlyBrand) return { ok: false, message: e.message }; throw e; }
  if (!/^[0-9a-f-]{36}$/.test(conversationId)) return { ok: false, message: "Conversation not found." };
  const ai = mikaAi();
  if (!ai) return { ok: false, message: MIKA_NOT_READY };
  const r = await mikaDraft(database(), { brandId: c.brand.id, userId: c.user.id }, c.access, c.allCountries, conversationId, ai);
  return r.ok ? { ok: true, text: r.text } : { ok: false, message: r.message };
}

export async function refreshInsightAction(leadId: string): Promise<{ ok: boolean; message?: string }> {
  let c;
  try { c = await requireWritableContext(); } catch (e) { if (e instanceof ReadOnlyBrand) return { ok: false, message: e.message }; throw e; }
  if (!/^[0-9a-f-]{36}$/.test(leadId)) return { ok: false, message: "Lead not found." };
  const ai = mikaAi();
  if (!ai) return { ok: false, message: MIKA_NOT_READY };
  const r = await refreshLeadInsight(database(), { brandId: c.brand.id, userId: c.user.id }, c.access, c.allCountries, leadId, ai);
  if (!r.ok) return { ok: false, message: r.message };
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/inbox", "layout");
  return { ok: true };
}

export async function askInsightsAction(question: string): Promise<InsightAskResult> {
  const c = await requireContext();
  if (!c.menus.insights) return { ok: false, message: "Mika Insights comes with the Business package and above." };
  const ai = mikaAi();
  if (!ai) return { ok: false, message: MIKA_NOT_READY };
  return askMikaInsights(database(), { brandId: c.brand.id, userId: c.user.id }, c.access, c.allCountries, String(question ?? ""), ai);
}

export async function saveInstructionsAction(_prev: { ok?: boolean; message?: string } | null, form: FormData): Promise<{ ok?: boolean; message?: string }> {
  let c;
  try { c = await requireWritableContext(); } catch (e) { if (e instanceof ReadOnlyBrand) return { message: e.message }; throw e; }
  if (!allowed(c, "mika.manage")) return { message: "You can't change Mika's instructions." };
  const pipeline = String(form.get("pipeline") ?? "");
  try {
    await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) =>
      saveMikaInstructions(tx, c.access, pipeline && /^[0-9a-f-]{36}$/.test(pipeline) ? pipeline : null, String(form.get("text") ?? ""), { type: "user", id: c.user.id }));
  } catch (e) {
    if (e instanceof MikaUnavailable) return { message: e.message };
    throw e;
  }
  revalidatePath("/settings");
  return { ok: true, message: "Saved" };
}

/** The Inbox switch for one chat: follow the number, attend (after X hours; 0 = straight away), or stop. */
export async function setChatMikaAction(conversationId: string, mode: "auto" | "on" | "off", resumeHours: number): Promise<{ ok: boolean; message?: string }> {
  let c;
  try { c = await requireWritableContext(); } catch (e) { if (e instanceof ReadOnlyBrand) return { ok: false, message: e.message }; throw e; }
  if (!/^[0-9a-f-]{36}$/.test(conversationId) || !["auto", "on", "off"].includes(mode)) return { ok: false, message: "Choose an option." };
  if (mode === "on" && !mikaAi()) return { ok: false, message: MIKA_NOT_READY };
  try {
    await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => setChatMika(tx, c.access, c.allCountries, conversationId, mode, Math.round(Number(resumeHours))));
  } catch (e) {
    if (e instanceof ChannelError || e instanceof MikaUnavailable) return { ok: false, message: e.message };
    throw e;
  }
  revalidatePath(`/inbox/${conversationId}`);
  return { ok: true };
}

/** Settings → Mika: autopilot replies per chat in 24 hours (or no limit). */
export async function setChatLimitAction(limit: number | null): Promise<{ ok: boolean; message?: string }> {
  let c;
  try { c = await requireWritableContext(); } catch (e) { if (e instanceof ReadOnlyBrand) return { ok: false, message: e.message }; throw e; }
  try {
    await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => setMikaChatLimit(tx, c.access, limit === null ? null : Math.round(Number(limit))));
  } catch (e) {
    if (e instanceof MikaUnavailable) return { ok: false, message: e.message };
    throw e;
  }
  revalidatePath("/settings");
  return { ok: true };
}

/** Settings → Mika → First contact: Mika says hello to new form leads in this pipeline (decision 0013). */
export async function setFirstContactAction(pipelineKey: string, on: boolean): Promise<{ ok: boolean; message?: string }> {
  let c;
  try { c = await requireWritableContext(); } catch (e) { if (e instanceof ReadOnlyBrand) return { ok: false, message: e.message }; throw e; }
  try {
    await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => setFirstContact(tx, c.access, String(pipelineKey).slice(0, 40), on === true));
  } catch (e) {
    if (e instanceof MikaUnavailable) return { ok: false, message: e.message };
    throw e;
  }
  revalidatePath("/settings");
  return { ok: true };
}
