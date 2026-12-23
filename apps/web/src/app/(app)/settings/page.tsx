// Settings: the brand's own look (white label) and its pipelines. Adding a pipeline counts against the package.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { withBrand, addPipeline, PIPELINE_TEMPLATES, LimitReached, getBrandLook, updateBrandLook, BrandLookError, brandImageUrl, listBranches, saveBranch, BranchError, packageLevel, suspendBranch, resumeBranch, deleteBranch, getMikaInstructions, getMikaChatLimit, getHandoffSettings, firstContactSettings, leadOwnerSettings, getLeadClock } from "@rakancode/core";
import { MikaInstructions } from "./MikaInstructions";
import { MikaChatLimit } from "./MikaChatLimit";
import { FirstContact } from "./FirstContact";
import { LeadOwners } from "./LeadOwners";
import { LeadColours } from "./LeadColours";
import { HandoffSettings } from "./HandoffSettings";
import { WhatsAppNumbers } from "./WhatsAppNumbers";
import { embeddedSignupSettings } from "@/lib/whatsapp";
import { listNumbers } from "@rakancode/core";
import { splitPhone } from "@/components/PhoneInput";
import { BrandForm } from "./BrandForm";
import { Branches } from "./Branches";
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

async function saveBranchAction(form: FormData) {
  "use server";
  const c = await requireWritableContext();
  const v = (k: string) => String(form.get(k) ?? "");
  let error: string | null = null;
  try {
    await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => saveBranch(tx, c.brand.id, {
      id: v("id") || null, name: v("name"), type: v("type"), status: v("status"), countryCode: v("country"),
      town: v("town"), state: v("state"), postcode: v("postcode"), address: v("address"),
      contactPhone: v("contact_phone") ? `+${v("contact_phone_code")}${v("contact_phone").replace(/\D/g, "").replace(/^0/, "")}` : null,
    }, c.access));
  } catch (e) {
    if (e instanceof BranchError || e instanceof LimitReached) error = e instanceof LimitReached ? `Your package allows ${e.max} branch${e.max === 1 ? "" : "es"}. Upgrade to add more.` : e.message;
    else throw e;
  }
  revalidatePath("/settings");
  redirect(error ? "/settings?open=branches&error=" + encodeURIComponent(error) : "/settings?open=branches&saved=branch");
}

async function branchControlAction(form: FormData) {
  "use server";
  const c = await requireWritableContext();
  const id = String(form.get("id") ?? ""), what = String(form.get("do") ?? "");
  let error: string | null = null, done = "";
  try {
    await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, async (tx) => {
      if (what === "suspend") { await suspendBranch(tx, c.brand.id, id, c.access); done = "suspended"; }
      else if (what === "resume") { await resumeBranch(tx, c.brand.id, id, c.access); done = "resumed"; }
      else if (what === "delete") {
        if (form.get("confirm") !== "on") throw new BranchError("Tick the box to confirm deleting the branch.");
        await deleteBranch(tx, c.brand.id, id, c.access); done = "deleted";
      }
    });
  } catch (e) {
    if (e instanceof BranchError) error = e.message; else throw e;
  }
  revalidatePath("/", "layout");
  redirect(error ? "/settings?open=branches&error=" + encodeURIComponent(error) : `/settings?open=branches&saved=branch_${done}`);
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
  const branchData = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, async (tx) => ({
    branches: await listBranches(tx, c.brand.id),
    countries: await tx.query<{ code: string; name: string }>("SELECT code, name FROM countries WHERE status <> 'closed' ORDER BY name"),
    level: await packageLevel(tx, c.brand.id),
    // Which branches this person may suspend or delete: all for HQ, their own for a Branch owner.
    owned: c.access.isOwner || c.access.isSuperAdmin ? null : (await tx.query<{ scope_id: string }>(
      "SELECT scope_id FROM role_assignments WHERE brand_id = $1 AND membership_id = $2 AND role_id = 'branch_owner' AND scope_type = 'unit' AND ended_at IS NULL",
      [c.brand.id, c.access.membershipId])).map((r) => r.scope_id),
    limit: ((await tx.query<{ limits: Record<string, unknown> }>("SELECT p.limits FROM brands b JOIN packages p ON p.id = b.package_id WHERE b.id = $1", [c.brand.id]))[0]?.limits.branches ?? null) as number | null,
  }));
  const numbers = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => listNumbers(tx, c.brand.id));
  const mikaOn = c.packageFeatures.includes("ai_replies");
  const mika = mikaOn ? await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, async (tx) => ({ ...(await getMikaInstructions(tx, c.brand.id)), chatLimit: await getMikaChatLimit(tx, c.brand.id), firstContact: await firstContactSettings(tx, c.brand.id) })) : null;
  const handoff = c.menus.handoffs ? await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => getHandoffSettings(tx, c.brand.id)) : null;
  const routing = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, async (tx) => ({ ...(await leadOwnerSettings(tx, c.brand.id)), clock: await getLeadClock(tx, c.brand.id) }));
  const have = new Set(pipelines.map((p) => p.key));
  const templates = Object.entries(PIPELINE_TEMPLATES).filter(([, t]) => !have.has(t.key));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 900 }}>
      <h1 style={{ margin: 0, fontSize: 24 }}>Settings</h1>
      {error ? <p className="error" role="alert" style={{ margin: 0 }}>{error}</p> : null}
      {saved === "brand" ? <p role="status" style={{ margin: 0 }}>Brand saved.</p> : null}
      {saved === "branch" ? <p role="status" style={{ margin: 0 }}>Branch saved.</p> : null}
      {saved?.startsWith("branch_") ? <p role="status" style={{ margin: 0 }}>Branch {saved.slice(7)}.</p> : null}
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
      <details className="set" name="settings" open={open === "routing"}>
        <summary><span className="set-title">New leads go to</span><span className="set-sub">One person per pipeline, or shared by role</span></summary>
        <div className="set-body">
          <LeadOwners pipelines={routing.pipelines} people={routing.people} canEdit={allowed(c, "settings.manage") && !c.readOnly} />
        </div>
      </details>
      <details className="set" name="settings" open={open === "colours"}>
        <summary><span className="set-title">Lead colours</span><span className="set-sub">Working hours, public holidays, and when a lead is late</span></summary>
        <div className="set-body">
          <LeadColours clock={routing.clock} canEdit={allowed(c, "settings.manage") && !c.readOnly} />
        </div>
      </details>
      <details className="set" name="settings" open={open === "branches"}>
        <summary><span className="set-title">Branches</span><span className="set-sub">{branchData.branches.length} · {branchData.branches.slice(0, 4).map((b) => b.name).join(", ")}{branchData.branches.length > 4 ? "…" : ""}</span></summary>
        <div className="set-body">
          <Branches branches={branchData.branches} countries={branchData.countries} canEdit={allowed(c, "branches.manage") && !c.readOnly}
            action={saveBranchAction} limit={branchData.limit} level={branchData.level} control={branchControlAction}
            controls={Object.fromEntries(branchData.branches.filter((b) => b.type !== "hq" && !c.readOnly && (branchData.owned === null || branchData.owned.includes(b.id)))
              .map((b) => [b.id, branchData.owned === null ? "hq" as const : "branch" as const]))} />
        </div>
      </details>
      <details className="set" name="settings" open={open === "whatsapp"}>
        <summary><span className="set-title">WhatsApp numbers</span><span className="set-sub">{numbers.length ? `${numbers.length} number${numbers.length === 1 ? "" : "s"}` : "Connect your WhatsApp numbers"}</span></summary>
        <div className="set-body">
          <WhatsAppNumbers numbers={numbers} pipelines={pipelines.map((p) => ({ key: p.key, name: p.name }))}
            canManage={allowed(c, "whatsapp.manage") && !c.readOnly} canLink={c.packageFeatures.includes("linked_numbers")} signup={embeddedSignupSettings()} autopilot={c.packageFeatures.includes("ai_replies")} />
        </div>
      </details>
      {handoff ? (
        <details className="set" name="settings" open={open === "handoffs"}>
          <summary><span className="set-title">Hand-offs</span><span className="set-sub">Branch clock {handoff.minutes} min · alerts{handoff.email ? " by email" : ""}{handoff.whatsapp ? `${handoff.email ? " and" : " by"} WhatsApp` : ""}</span></summary>
          <div className="set-body">
            <HandoffSettings minutes={handoff.minutes} email={handoff.email} whatsapp={handoff.whatsapp} canEdit={allowed(c, "settings.manage") && !c.readOnly}
              hasQrNumber={numbers.some((n) => n.kind === "whatsapp_linked" && n.link_state === "connected")} />
          </div>
        </details>
      ) : null}
      {mika ? (
        <details className="set" name="settings" open={open === "mika"}>
          <summary><span className="set-title">Mika</span><span className="set-sub">What Mika knows about {c.brand.name}, for drafts and summaries</span></summary>
          <div className="set-body">
            <MikaChatLimit limit={mika.chatLimit} canEdit={allowed(c, "mika.manage") && !c.readOnly} />
            <FirstContact pipelines={mika.firstContact} canEdit={allowed(c, "mika.manage") && !c.readOnly} />
            <MikaInstructions brandName={c.brand.name} brand={mika.brand} pipelines={mika.pipelines} canEdit={allowed(c, "mika.manage") && !c.readOnly} />
          </div>
        </details>
      ) : null}
    </div>
  );
}
