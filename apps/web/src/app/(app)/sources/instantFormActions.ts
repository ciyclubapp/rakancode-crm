"use server";
// Meta Instant Forms on the Lead sources screen (decision 0012). Only the one-off sign-in code and public
// ids come from the browser; Page tokens and the app secret stay on the server.
import { revalidatePath } from "next/cache";
import {
  withBrand, connectMetaPages, listPageForms, setFormPipeline, fetchRecentFormLeads, disconnectMetaPage,
  LeadAdsError, MetaError, type MetaFormRow,
} from "@rakancode/core";
import { database } from "@/lib/db";
import { requireWritableContext, allowed, ReadOnlyBrand } from "@/lib/context";
import { metaLeadsConfig } from "@/lib/metaLeads";

type Result<T = undefined> = { ok: true; message?: string; data?: T } | { ok: false; message: string };

async function ctx() {
  try {
    const c = await requireWritableContext();
    if (!allowed(c, "sources.manage")) return { error: "You can't manage lead sources." } as const;
    const cfg = metaLeadsConfig();
    if (!cfg) return { error: "Facebook Instant Forms aren't set up on this server yet." } as const;
    return { c, cfg } as const;
  } catch (e) {
    if (e instanceof ReadOnlyBrand) return { error: e.message } as const;
    throw e;
  }
}

function fail(e: unknown, what: string): { ok: false; message: string } {
  if (e instanceof LeadAdsError) return { ok: false, message: e.message };
  if (e instanceof MetaError) return { ok: false, message: `Facebook said: ${e.message}` };
  console.error(what, e instanceof Error ? e.message : String(e));
  return { ok: false, message: "Something went wrong. Please try again." };
}

export async function connectPagesAction(code: string): Promise<Result> {
  const x = await ctx();
  if ("error" in x) return { ok: false, message: x.error! };
  try {
    const r = await connectMetaPages(database(), x.c.access, typeof code === "string" ? code.slice(0, 2000) : "", x.cfg);
    revalidatePath("/sources");
    const done = r.filter((p) => p.outcome === "connected").map((p) => p.name);
    const notes = [
      ...r.filter((p) => p.outcome === "elsewhere").map((p) => `${p.name} is already connected to another workspace`),
      ...r.filter((p) => p.outcome === "no_access").map((p) => `${p.name} skipped: you need to be able to advertise on it`),
    ];
    if (!done.length) return { ok: false, message: notes.join(". ") || "No Pages were connected." };
    return { ok: true, message: `Connected: ${done.join(", ")}.${notes.length ? ` ${notes.join(". ")}.` : ""} Now choose a pipeline for each form.` };
  } catch (e) { return fail(e, "connect pages failed"); }
}

export async function listFormsAction(pageRowId: string): Promise<Result<MetaFormRow[]>> {
  const x = await ctx();
  if ("error" in x) return { ok: false, message: x.error! };
  try { return { ok: true, data: await listPageForms(database(), x.c.access, String(pageRowId), x.cfg) }; }
  catch (e) { return fail(e, "list forms failed"); }
}

export async function setFormPipelineAction(input: { pageId: string; formId: string; formName: string; pipeline: string }): Promise<Result> {
  const x = await ctx();
  if ("error" in x) return { ok: false, message: x.error! };
  try {
    const id = await withBrand(database(), { brandId: x.c.brand.id, userId: x.c.user.id }, (tx) => setFormPipeline(tx, x.c.access, {
      pageId: String(input.pageId), formId: String(input.formId), formName: String(input.formName).slice(0, 160), pipelineKey: String(input.pipeline) || null,
    }));
    revalidatePath("/sources");
    return { ok: true, message: id ? "Saved. New leads from this form go there." : "This form's leads are no longer taken in." };
  } catch (e) { return fail(e, "set form pipeline failed"); }
}

export async function fetchRecentAction(formId: string, days: number): Promise<Result> {
  const x = await ctx();
  if ("error" in x) return { ok: false, message: x.error! };
  try {
    const r = await fetchRecentFormLeads(database(), x.c.access, String(formId), Number(days) || 30, x.cfg);
    revalidatePath("/sources");
    return { ok: true, message: r.found === 0 ? "No leads in that time." : `${r.found} found, ${r.added} new brought in${r.found > r.added ? ` (${r.found - r.added} were already here)` : ""}.` };
  } catch (e) { return fail(e, "fetch recent leads failed"); }
}

export async function disconnectPageAction(pageRowId: string): Promise<Result> {
  const x = await ctx();
  if ("error" in x) return { ok: false, message: x.error! };
  try {
    await disconnectMetaPage(database(), x.c.access, String(pageRowId), x.cfg);
    revalidatePath("/sources");
    return { ok: true, message: "Disconnected. Leads from this Page's forms are no longer taken in." };
  } catch (e) { return fail(e, "disconnect page failed"); }
}
