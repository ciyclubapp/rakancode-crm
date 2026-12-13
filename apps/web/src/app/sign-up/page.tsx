import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { createBrand } from "@rakancode/core";
import { auth } from "@/lib/auth";
import { database } from "@/lib/db";
import { COUNTRIES } from "@/lib/countries";
import { PhoneInput } from "@/components/PhoneInput";
import { AuthFrame } from "@/components/AuthFrame";
import { hostBrand, onPartnerAddress } from "@/lib/hostBrand";

function slugify(s: string) {
  return s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "brand";
}

async function signUp(form: FormData) {
  "use server";
  // A partner's own address is invitation-only: no new Rakancode workspaces from there.
  if (await onPartnerAddress()) redirect("/sign-up");
  const session = await auth().api.getSession({ headers: await headers() });
  const name = session?.user.name ?? String(form.get("name") ?? "").trim();
  const email = session?.user.email ?? String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const brandName = String(form.get("brand") ?? "").trim();
  const country = COUNTRIES.find((c) => c.code === form.get("country"));
  if (!name || !brandName || !country) redirect("/sign-up?error=missing");
  // Someone already signed in (for example, the brand step failed last time) only finishes the brand.
  const existing = await auth().api.getSession({ headers: await headers() });
  let userId: string;
  if (existing) {
    userId = existing.user.id;
  } else {
    try {
      const r = await auth().api.signUpEmail({ body: { name, email, password }, headers: await headers() });
      userId = r.user.id;
    } catch {
      redirect("/sign-up?error=account");
    }
  }
  const mobileCode = String(form.get("mobile_code") ?? country.callingCode);
  const mobileRaw = String(form.get("mobile") ?? "").trim();
  const mobile = !mobileRaw ? null : mobileRaw.startsWith("+") ? mobileRaw : `+${mobileCode}${mobileRaw.replace(/\D/g, "").replace(/^0/, "")}`;
  await createBrand(database(), {
    owner: { id: userId, email, name, mobile },
    brand: { name: brandName, slug: `${slugify(brandName)}-${crypto.randomUUID().slice(0, 4)}`, packageId: "starter",
      headCountry: { code: country.code, name: country.name, callingCode: country.callingCode, languages: [...country.languages] } },
  });
  redirect("/desk");
}

const ERRORS: Record<string, string> = {
  missing: "Please fill in every field.",
  account: "We couldn't create that account. The email may already be in use, or the password is shorter than 10 characters.",
};

export const dynamic = "force-dynamic";

export default async function SignUp({ searchParams }: { searchParams: Promise<{ error?: string; step?: string }> }) {
  const { error } = await searchParams;
  const session = await auth().api.getSession({ headers: await headers() });
  const partner = (await onPartnerAddress()) ? await hostBrand() : null;
  if (partner) {
    return (
      <AuthFrame>
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <h1 style={{ margin: 0, fontSize: "1.4rem" }}>Joining {partner.name}?</h1>
          <p style={{ margin: 0 }}>Accounts here are by invitation. Ask your manager to invite you; the invitation comes by email or WhatsApp with a link to set up your account.</p>
          <p className="muted" style={{ margin: 0 }}>Already have an account? <a href="/sign-in">Sign in</a></p>
        </div>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame>
      <form action={signUp} className="card" style={{ width: "100%", maxWidth: 440, display: "flex", flexDirection: "column", gap: 14 }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>Start Rakancode free</h1>
        <p className="muted" style={{ margin: 0 }}>Starter is free forever. Upgrade any time.</p>
        {error ? <p className="error" role="alert">{ERRORS[error] ?? "Something went wrong."}</p> : null}
        {session ? <p style={{ margin: 0 }}>Signed in as <b>{session.user.email}</b>. Name your workspace to finish.</p> : <>
          <label className="field">Full name<input name="name" autoComplete="name" required /></label>
          <label className="field">Work email<input name="email" type="email" autoComplete="email" required /></label>
          <label className="field">Password (10+ characters)<input name="password" type="password" autoComplete="new-password" minLength={10} required /></label>
        </>}
        <PhoneInput name="mobile" label="Mobile number" />
        <label className="field">Company or brand name<input name="brand" required /></label>
        <label className="field">Main country
          <select name="country" defaultValue="MY">{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select>
        </label>
        <button className="btn primary" type="submit">Create my workspace</button>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>Already have an account? <a href="/sign-in">Sign in</a></p>
      </form>
    </AuthFrame>
  );
}
