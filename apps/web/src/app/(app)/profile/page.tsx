// My profile: name, mobile, photo, language, and whether I'm taking new leads.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { withBrand, listTeam, updateMember, TeamError } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireContext, requireWritableContext } from "@/lib/context";
import { PhoneInput, splitPhone } from "@/components/PhoneInput";
import { PhotoInput } from "@/components/PhotoInput";
import { LANGUAGES } from "@/lib/languages";
import { cookies } from "next/headers";
import { TextSizePicker } from "@/components/TextSizePicker";
import { textSizeFrom } from "@/lib/textSize";
import { ThemePicker } from "@/components/ThemePicker";

async function saveProfile(form: FormData) {
  "use server";
  const c = await requireWritableContext();
  let error = "";
  try {
    await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => updateMember(tx, c.brand.id, c.access.membershipId, {
      fullName: String(form.get("full_name") ?? ""), mobile: String(form.get("mobile") ?? ""), mobileCallingCode: String(form.get("mobile_code") ?? "60"),
      language: String(form.get("language") ?? "") || null, photo: String(form.get("photo") ?? "") || null,
      availableForLeads: form.get("available_for_leads") === "on",
    }, c.access));
  } catch (e) {
    if (!(e instanceof TeamError)) throw e;
    error = e.message;
  }
  revalidatePath("/", "layout");
  redirect(error ? `/profile?error=${encodeURIComponent(error)}` : "/profile?saved=1");
}

async function saveBrief(form: FormData) {
  "use server";
  const c = await requireWritableContext();
  await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) =>
    tx.query("UPDATE memberships SET morning_brief = $2 WHERE id = $1", [c.access.membershipId, form.get("brief") === "on"]));
  revalidatePath("/profile");
  redirect("/profile?saved=1");
}

export default async function Profile({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const q = await searchParams;
  const c = await requireContext();
  const me = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, async (tx) => (await listTeam(tx, c.brand.id)).find((m) => m.membership_id === c.access.membershipId)!);
  const phone = splitPhone(me.mobile);
  const jar = await cookies();
  const brief = c.packageFeatures.includes("ai_replies")
    ? (await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => tx.query<{ morning_brief: boolean }>("SELECT morning_brief FROM memberships WHERE id = $1", [c.access.membershipId])))[0]?.morning_brief ?? true
    : null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 560 }}>
      <h1 style={{ margin: 0, fontSize: 22 }}>My profile</h1>
      <p className="muted" style={{ margin: 0 }}>{me.email} · {me.is_owner ? "Owner" : me.roles.map((r) => r.name + (r.scope_name ? ` (${r.scope_name})` : "")).join(", ")}</p>
      {q.saved ? <p role="status" style={{ margin: 0 }}>Saved.</p> : null}
      {q.error ? <p className="error" role="alert" style={{ margin: 0 }}>{q.error}</p> : null}
      <section className="card" aria-labelledby="look" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <h2 id="look" style={{ margin: 0, fontSize: 16 }}>Display</h2>
        <div className="field">Text size<TextSizePicker initial={textSizeFrom(jar.get("rc_text")?.value)} /></div>
        <div className="field">Theme<ThemePicker initial={c.theme} /></div>
        <span className="muted" style={{ fontSize: 13 }}>Saved on this device.</span>
      </section>
      {brief !== null ? (
        <form action={saveBrief} className="card" aria-labelledby="brief-h" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h2 id="brief-h" style={{ margin: 0, fontSize: 16 }}>Mika's morning brief</h2>
          <label style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
            <input type="checkbox" name="brief" defaultChecked={brief} style={{ marginTop: 4 }} />
            <span>Email me my brief at 8:30 each morning: chats waiting for my reply, hot leads, new leads and my quiet leads. Days with nothing to report send nothing.</span>
          </label>
          <button className="btn" type="submit" style={{ alignSelf: "flex-start" }} disabled={c.readOnly}>Save</button>
        </form>
      ) : null}
      <form action={saveProfile} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <label className="field">Full name<input name="full_name" defaultValue={me.full_name ?? ""} required /></label>
        <PhoneInput name="mobile" label="Mobile number" defaultCode={phone.code} defaultNumber={phone.number} />
        <PhotoInput name="photo" initial={me.photo} />
        <label className="field">Language
          <select name="language" defaultValue={me.language ?? ""}>
            <option value="">Brand default</option>
            {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
          </select>
          <span className="muted" style={{ fontSize: 13 }}>Screens are in English for now; your choice is kept for when other languages arrive.</span>
        </label>
        <label style={{ display: "flex", gap: 8, alignItems: "center", minHeight: 32 }}>
          <input type="checkbox" name="available_for_leads" defaultChecked={me.available_for_leads} /> Available for new leads (switch off during leave)
        </label>
        <button className="btn primary" type="submit">Save</button>
      </form>
    </div>
  );
}
