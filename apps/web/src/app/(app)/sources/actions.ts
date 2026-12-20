"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { withBrand, addSource, updateSource, newSourceLink, fieldKey } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireWritableContext as requireContext, allowed, ReadOnlyBrand } from "@/lib/context";

export interface LinkResult { ok: boolean; url?: string; message?: string }

async function base(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  return host ? `https://${host}` : "";
}

export async function addSourceAction(_prev: LinkResult | null, form: FormData): Promise<LinkResult> {
  const c = await requireContext().catch((e) => { if (e instanceof ReadOnlyBrand) return null; throw e; });
  if (!c) return { ok: false, message: new ReadOnlyBrand().message };
  if (!allowed(c, "sources.manage")) return { ok: false, message: "You can't manage lead sources." };
  const name = String(form.get("name") ?? "").trim();
  const pipelineKey = String(form.get("pipeline") ?? "");
  const site = String(form.get("site") ?? "").trim() || null;
  if (!name) return { ok: false, message: "Give the source a name." };
  const key = fieldKey(name).replace(/_/g, "-").slice(0, 50) || "form";
  try {
    const url = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, async (tx) => {
      const exists = await tx.query("SELECT 1 FROM lead_sources WHERE brand_id = $1 AND key = $2", [c.brand.id, key]);
      if (exists[0]) throw new Error("A source with that name already exists.");
      const id = await addSource(tx, c.brand.id, { key, name, kind: "form", pipelineKey, site }, { type: "user", id: c.user.id });
      return `${await base()}/api/intake/${await newSourceLink(tx, c.brand.id, id, { type: "user", id: c.user.id })}`;
    });
    revalidatePath("/sources");
    return { ok: true, url };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Could not add the source." };
  }
}

export async function newLinkAction(sourceId: string): Promise<LinkResult> {
  const c = await requireContext().catch((e) => { if (e instanceof ReadOnlyBrand) return null; throw e; });
  if (!c) return { ok: false, message: new ReadOnlyBrand().message };
  if (!allowed(c, "sources.manage")) return { ok: false, message: "You can't manage lead sources." };
  const token = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id },
    (tx) => newSourceLink(tx, c.brand.id, sourceId, { type: "user", id: c.user.id }));
  revalidatePath("/sources");
  return { ok: true, url: `${await base()}/api/intake/${token}` };
}

export async function updateSourceAction(sourceId: string, input: { name: string; site: string; pipeline?: string }): Promise<{ ok: boolean; message?: string }> {
  const c = await requireContext().catch((e) => { if (e instanceof ReadOnlyBrand) return null; throw e; });
  if (!c) return { ok: false, message: new ReadOnlyBrand().message };
  if (!allowed(c, "sources.manage")) return { ok: false, message: "You can't manage lead sources." };
  try {
    await withBrand(database(), { brandId: c.brand.id, userId: c.user.id },
      (tx) => updateSource(tx, c.brand.id, String(sourceId), { name: String(input.name ?? ""), site: String(input.site ?? "") || null, pipelineKey: input.pipeline ? String(input.pipeline) : null }, { type: "user", id: c.user.id }));
    revalidatePath("/sources");
    return { ok: true };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Could not save." };
  }
}
