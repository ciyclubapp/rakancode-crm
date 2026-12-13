// Settings: the brand's own look (white label) and its pipelines. Adding a pipeline counts against the package.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { withBrand, addPipeline, PIPELINE_TEMPLATES, LimitReached, getBrandLook, updateBrandLook, BrandLookError, brandImageUrl } from "@rakancode/core";
import { splitPhone } from "@/components/PhoneInput";
import { BrandForm } from "./BrandForm";
import { database } from "@/lib/db";
import { requireContext, requireWritableContext, allowed } from "@/lib/context";

async function addPipelineAction(form: FormData) {
  "use server";
  const c = await requireWritableContext();
  if (!allowed(c, "pipelines.manage")) redirect("/settings?open=pipelines&error=" + encodeURIComponent("Only the brand owner or a director can add pipelines."));
  const template = String(form.get("template") ?? "");
  let error: string | null = null;
  try {
    await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => addPipeline(tx, c.brand.id, template, { type: "user", id: c.user.id }));
  } catch (e) {
    error = e instanceof LimitReached ? `Your ${c.brand.packageId} package allows ${e.max} pipeline${e.max === 1 ? "" : "s"}. Upgrade to add more.` : "Could not add the pipeline.";
  }
  revalidatePath("/settings");
  redirect(error ? "/settings?open=pipelines&error=" + encodeURIComponent(error) : "/settings?open=pipelines");
}

async function saveBrandAction(form: FormData) {
  "use server";
  const c = await requireWritableContext();
  if (!allowed(c, "settings.manage")) redirect("/settings?open=brand&error=" + encodeURIComponent("Only the owner or someone with brand settings can change the brand."));
  const v = (k: string) => String(form.get(k) ?? "");
  let error: string | null = null;
  try {
    await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => updateBrandLook(tx, c.brand.id, {
      name: v("name"), logo: v("logo") || null, accentColor: v("accent_color") || null, website: v("website") || null,
      contactEmail: v("contact_email") || null, favicon: v("favicon") || null, headerStyle: v("header_style") || "both", nameFont: v("name_font") || null, signInHeading: v("sign_in_heading") || null, nameColor: v("name_color") || null, contactPhone: v("contact_phone") || null, callingCode: v("contact_phone_code") || "60",
    }, { type: "user", id: c.user.id }));
  } catch (e) {
    if (!(e instanceof BrandLookError)) throw e;
    error = e.message;
  }
  revalidatePath("/", "layout");
  redirect(error ? "/settings?open=brand&error=" + encodeURIComponent(error) : "/settings?saved=brand");
}

export default async function Settings({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string; open?: string }> }) {
  const { error, saved, open: openParam } = await searchParams;
  // Which section to show open: the one just saved, or named in the address (?open=pipelines).
  const open = saved === "brand" ? "brand" : openParam ?? null;
  const c = await requireContext();
  const pipelines = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) =>
    tx.query<{ key: string; name: string; stages: string }>(
      "SELECT p.key, p.name, string_agg(s.name, ' → ' ORDER BY s.position) FILTER (WHERE s.outcome <> 'lost') AS stages FROM pipelines p JOIN stages s ON s.pipeline_id = p.id WHERE p.active GROUP BY p.id ORDER BY p.position"));
  const look = (await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => getBrandLook(tx, c.brand.id)))!;
  // The form shows the images by address; they are only sent back when changed.
  const v = (s: string | null) => (s ? String(s.length) + s.slice(-12).replace(/[^A-Za-z0-9]/g, "") : null);
  const formLook = { ...look, logo: brandImageUrl(c.brand.id, "logo", v(look.logo)), favicon: look.favicon ? brandImageUrl(c.brand.id, "favicon", v(look.favicon)) : null };
  const have = new Set(pipelines.map((p) => p.key));
  const templates = Object.entries(PIPELINE_TEMPLATES).filter(([, t]) => !have.has(t.key));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 900 }}>
      <h1 style={{ margin: 0, fontSize: 24 }}>Settings</h1>
      {error ? <p className="error" role="alert" style={{ margin: 0 }}>{error}</p> : null}
      {saved === "brand" ? <p role="status" style={{ margin: 0 }}>Brand saved.</p> : null}
      {/* Sections stay closed until picked; opening one closes the others. After saving, it stays open. */}
      <details className="set" name="settings" open={open === "brand"}>
        <summary><span className="set-title">Brand</span><span className="set-sub">Name, logo, colours, browser icon and sign-in page</span></summary>
        <div className="set-body">
          <BrandForm action={saveBrandAction} initial={formLook} phone={splitPhone(look.contact_phone)} canEdit={allowed(c, "settings.manage") && !c.readOnly} />
        </div>
      </details>
      <details className="set" name="settings" open={open === "pipelines"}>
        <summary><span className="set-title">Pipelines</span><span className="set-sub">{pipelines.length} active · {pipelines.map((p) => p.name).join(", ")}</span></summary>
        <div className="set-body">
          <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 8 }}>
            {pipelines.map((p) => <li key={p.key}><b>{p.name}</b><div className="muted" style={{ fontSize: 13 }}>{p.stages}</div></li>)}
          </ul>
          {allowed(c, "pipelines.manage") && templates.length ? (
            <form action={addPipelineAction} style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
              <select name="template" aria-label="Pipeline to add" style={{ flex: "1 1 220px", minHeight: 44, padding: "0 12px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", color: "var(--text)" }}>
                {templates.map(([id, t]) => <option key={id} value={id}>{t.name}</option>)}
              </select>
              <button className="btn primary" type="submit">Add pipeline</button>
            </form>
          ) : null}
        </div>
      </details>
    </div>
  );
}
