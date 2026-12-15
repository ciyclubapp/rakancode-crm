"use server";
// Everything a person can do to leads from the screens. Each action re-checks who is asking and what
// they may do; the business rules and the brand wall do the rest.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  withBrand, getLead, moveStage, addNote, setLeadField, intakeLead, addSource, MissingFields, IntakeRejected,
  flattenForm, mapForm, fieldKey, type Tx,
} from "@rakancode/core";
import { database } from "@/lib/db";
import { requireWritableContext as requireContext, allowed, allowedAnywhere, ReadOnlyBrand, type AppContext } from "@/lib/context";
import { parseCsv } from "@/lib/csv";

export interface ActionResult { ok: boolean; message?: string }

async function scoped<T>(fn: (tx: Tx, c: AppContext) => Promise<T>): Promise<T> {
  const c = await requireContext();
  return withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => fn(tx, c));
}

/** The lead, if this person may see it and may edit leads (or owns it). */
async function editableLead(tx: Tx, c: AppContext, leadId: string) {
  const lead = await getLead(tx, c.access, c.allCountries, leadId, allowed(c, "prices.see"));
  if (!lead) return null;
  const mayEdit = allowed(c, "leads.edit", { country: lead.country_code, pipeline: lead.pipeline_id }) || lead.owner_membership_id === c.access.membershipId;
  return mayEdit ? lead : null;
}

export async function moveStageAction(leadId: string, stageKey: string): Promise<ActionResult> {
  return readOnlyAsMessage(() => scoped(async (tx, c) => {
    if (!(await editableLead(tx, c, leadId))) return { ok: false, message: "You can't change this lead." };
    try {
      await moveStage(tx, c.brand.id, leadId, stageKey, { type: "user", id: c.user.id });
    } catch (e) {
      if (e instanceof MissingFields) return { ok: false, message: e.message };
      throw e;
    }
    revalidatePath(`/leads/${leadId}`);
    return { ok: true };
  }));
}

async function readOnlyAsMessage<T extends { ok: boolean; message?: string }>(fn: () => Promise<T>): Promise<T | ActionResult> {
  try { return await fn(); } catch (e) { if (e instanceof ReadOnlyBrand) return { ok: false, message: e.message }; throw e; }
}

export async function addNoteAction(leadId: string, form: FormData): Promise<void> {
  await scoped(async (tx, c) => {
    if (!(await editableLead(tx, c, leadId))) return;
    await addNote(tx, c.brand.id, leadId, String(form.get("note") ?? ""), { type: "user", id: c.user.id });
  }).catch((e) => { if (!(e instanceof ReadOnlyBrand)) throw e; });
  revalidatePath(`/leads/${leadId}`);
}

export async function setFieldAction(leadId: string, key: string, value: string): Promise<ActionResult> {
  return readOnlyAsMessage(() => scoped(async (tx, c) => {
    const lead = await editableLead(tx, c, leadId);
    if (!lead) return { ok: false, message: "You can't change this lead." };
    const def = lead.field_defs.find((d) => d.key === key);
    if (!def) return { ok: false, message: "You can't change this field." };   // includes sensitive fields for people without prices.see
    const v = value.trim();
    const typed = def.type === "number" || def.type === "money" ? (v === "" ? null : Number(v.replace(/[^0-9.]/g, ""))) : v;
    if (typeof typed === "number" && Number.isNaN(typed)) return { ok: false, message: "Please enter a number." };
    await setLeadField(tx, c.brand.id, leadId, key, typed, { type: "user", id: c.user.id });
    revalidatePath(`/leads/${leadId}`);
    return { ok: true };
  }));
}

/** A brand's source for leads typed in or imported by people, made on first use. */
async function peopleSource(tx: Tx, c: AppContext, pipelineKey: string, kind: "manual" | "import"): Promise<string> {
  const key = `${kind}-${pipelineKey}`.replace(/_/g, "-");
  const s = await tx.query<{ id: string }>("SELECT id FROM lead_sources WHERE brand_id = $1 AND key = $2", [c.brand.id, key]);
  if (s[0]) return s[0].id;
  return addSource(tx, c.brand.id, { key, name: kind === "manual" ? "Added by hand" : "Imported list", kind, pipelineKey }, { type: "user", id: c.user.id });
}

export async function addLeadAction(form: FormData): Promise<void> {
  const pipelineKey = String(form.get("pipeline") ?? "");
  let leadId: string | null = null;
  let error: string | null = null;
  await scoped(async (tx, c) => {
    if (!allowedAnywhere(c, "leads.edit") && !allowedAnywhere(c, "leads.import")) { error = "You can't add leads."; return; }
    const sourceId = await peopleSource(tx, c, pipelineKey, "manual");
    try {
      const r = await intakeLead(tx, c.brand.id, {
        sourceId, name: String(form.get("name") ?? ""), phone: String(form.get("phone") ?? ""), email: String(form.get("email") ?? ""),
        countryCode: String(form.get("country") ?? "") || null, fields: { enquiry: String(form.get("note") ?? "") },
      }, { type: "user", id: c.user.id });
      leadId = r.leadId;
    } catch (e) {
      if (e instanceof IntakeRejected) { error = e.message; return; }
      throw e;
    }
  }).catch((e) => { if (e instanceof ReadOnlyBrand) error = e.message; else throw e; });
  if (error) redirect(`/leads?pipeline=${encodeURIComponent(pipelineKey)}&error=${encodeURIComponent(error)}`);
  redirect(`/leads/${leadId}`);
}

export interface ImportResult { ok: boolean; created: number; merged: number; rejected: { row: number; reason: string }[]; message?: string }

const MAX_ROWS = 500;

export async function importCsvAction(prev: ImportResult | null, form: FormData): Promise<ImportResult> {
  try { return await importCsv(prev, form); }
  catch (e) { if (e instanceof ReadOnlyBrand) return { ok: false, created: 0, merged: 0, rejected: [], message: e.message }; throw e; }
}

async function importCsv(_prev: ImportResult | null, form: FormData): Promise<ImportResult> {
  const file = form.get("file");
  const pipelineKey = String(form.get("pipeline") ?? "");
  if (!(file instanceof File) || file.size === 0) return { ok: false, created: 0, merged: 0, rejected: [], message: "Choose a CSV file." };
  if (file.size > 2 * 1024 * 1024) return { ok: false, created: 0, merged: 0, rejected: [], message: "The file is over 2 MB. Split it into smaller files." };
  const rows = parseCsv(await file.text());
  if (rows.length < 2) return { ok: false, created: 0, merged: 0, rejected: [], message: "The file has no rows under the header." };
  if (rows.length - 1 > MAX_ROWS) return { ok: false, created: 0, merged: 0, rejected: [], message: `Up to ${MAX_ROWS} rows per file. This one has ${rows.length - 1}.` };
  const header = rows[0]!.map((h) => fieldKey(h));
  return scoped(async (tx, c) => {
    if (!allowed(c, "leads.import")) return { ok: false, created: 0, merged: 0, rejected: [], message: "You can't import leads." };
    const sourceId = await peopleSource(tx, c, pipelineKey, "import");
    const result: ImportResult = { ok: true, created: 0, merged: 0, rejected: [] };
    for (const [i, cells] of rows.slice(1).entries()) {
      if (cells.every((v) => v.trim() === "")) continue;
      const record: Record<string, string> = {};
      header.forEach((h, j) => { if (h && cells[j] !== undefined) record[h] = cells[j]!; });
      const m = mapForm(flattenForm(record));
      try {
        const r = await intakeLead(tx, c.brand.id, { sourceId, name: m.name, phone: m.phone, email: m.email, countryCode: m.countryCode, fields: m.fields },
          { type: "user", id: c.user.id });
        if (r.outcome === "created") result.created++; else result.merged++;
      } catch (e) {
        if (e instanceof IntakeRejected) result.rejected.push({ row: i + 2, reason: e.message });
        else throw e;
      }
    }
    revalidatePath("/leads");
    return result;
  });
}
