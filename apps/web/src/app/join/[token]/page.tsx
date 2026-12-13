// Joining a team from an invitation link: set a password (or sign in), check details, join.
import { headers, cookies } from "next/headers";
import { redirect } from "next/navigation";
import { withBrand, invitationForToken, acceptInvitation, TeamError } from "@rakancode/core";
import { auth } from "@/lib/auth";
import { database } from "@/lib/db";
import { PhoneInput, splitPhone } from "@/components/PhoneInput";
import { PhotoInput } from "@/components/PhotoInput";
import { LANGUAGES } from "@/lib/languages";

export const dynamic = "force-dynamic";

async function join(token: string, form: FormData) {
  "use server";
  const inv = await withBrand(database(), {}, (tx) => invitationForToken(tx, token));
  if (!inv) redirect(`/join/${token}`);
  const h = await headers();
  let session = await auth().api.getSession({ headers: h });
  if (!session) {
    const password = String(form.get("password") ?? "");
    const name = String(form.get("full_name") ?? inv.fullName);
    try {
      await auth().api.signUpEmail({ body: { email: inv.email, password, name }, headers: h });
    } catch {
      try {
        await auth().api.signInEmail({ body: { email: inv.email, password }, headers: h });
      } catch {
        redirect(`/join/${token}?error=${encodeURIComponent("That password doesn't match the existing account for this email, or is shorter than 10 characters.")}`);
      }
    }
    redirect(`/join/${token}?step=details`);
  }
  let brandId = "";
  try {
    const r = await withBrand(database(), { brandId: inv.brandId, userId: session.user.id }, (tx) => acceptInvitation(tx, token, { id: session!.user.id, email: session!.user.email }, {
      fullName: String(form.get("full_name") ?? ""), mobile: String(form.get("mobile") ?? ""), mobileCallingCode: String(form.get("mobile_code") ?? "60"),
      language: String(form.get("language") ?? "") || null, photo: String(form.get("photo") ?? "") || null,
    }));
    brandId = r.brandId;
  } catch (e) {
    if (!(e instanceof TeamError)) throw e;
    redirect(`/join/${token}?error=${encodeURIComponent(e.message)}`);
  }
  (await cookies()).set("rc_brand", brandId, { path: "/", maxAge: 31536000, sameSite: "lax" });
  redirect("/desk");
}

export default async function Join({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string }> }) {
  const { token } = await params;
  const { error } = await searchParams;
  const inv = await withBrand(database(), {}, (tx) => invitationForToken(tx, token));
  const session = await auth().api.getSession({ headers: await headers() });
  const box = { width: "100%", maxWidth: 460, display: "flex", flexDirection: "column" as const, gap: 14 };
  const page = (body: React.ReactNode) => (
    <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>{body}</main>
  );
  if (!inv) return page(
    <div className="card" style={box}>
      <h1 style={{ margin: 0, fontSize: 22 }}>This invitation can't be used</h1>
      <p className="muted" style={{ margin: 0 }}>It may have been used already, cancelled, or it's older than 14 days. Ask the person who invited you for a new link.</p>
      <a className="btn" href="/sign-in">Sign in</a>
    </div>);
  if (session && session.user.email.toLowerCase() !== inv.email) return page(
    <div className="card" style={box}>
      <h1 style={{ margin: 0, fontSize: 22 }}>Join {inv.brandName}</h1>
      <p style={{ margin: 0 }}>This invitation is for <b>{inv.email}</b>, but you're signed in as {session.user.email}.</p>
      <p className="muted" style={{ margin: 0 }}>Sign out first (or open the link in a private window), then open the link again.</p>
    </div>);
  const phone = splitPhone(inv.mobile);
  return page(
    <form action={join.bind(null, token)} className="card" style={box}>
      <h1 style={{ margin: 0, fontSize: 22 }}>Join {inv.brandName}</h1>
      <p className="muted" style={{ margin: 0 }}>You were invited as <b>{inv.email}</b>.</p>
      {error ? <p className="error" role="alert" style={{ margin: 0 }}>{error}</p> : null}
      {!session ? (
        <>
          <label className="field">Full name<input name="full_name" defaultValue={inv.fullName} required /></label>
          <label className="field">Choose a password (10+ characters; or your existing Rakancode password)
            <input name="password" type="password" autoComplete="new-password" minLength={10} required /></label>
          <button className="btn primary" type="submit">Continue</button>
        </>
      ) : (
        <>
          <label className="field">Full name<input name="full_name" defaultValue={session.user.name || inv.fullName} required /></label>
          <PhoneInput name="mobile" label="Mobile number" defaultCode={phone.code} defaultNumber={phone.number} />
          <PhotoInput name="photo" />
          <label className="field">Language
            <select name="language" defaultValue=""><option value="">Brand default</option>{LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select>
          </label>
          <button className="btn primary" type="submit">Join {inv.brandName}</button>
        </>
      )}
    </form>);
}
