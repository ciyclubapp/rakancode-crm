import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { AuthFrame } from "@/components/AuthFrame";
import { hostBrand, onPartnerAddress } from "@/lib/hostBrand";
import { DEFAULT_SIGN_IN_HEADING } from "@rakancode/core/accent";

async function signIn(form: FormData) {
  "use server";
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  try {
    await auth().api.signInEmail({ body: { email, password }, headers: await headers() });
  } catch {
    redirect("/sign-in?error=1");
  }
  redirect("/desk");
}

export default async function SignIn({ searchParams }: { searchParams: Promise<{ error?: string; reset?: string }> }) {
  const { error, reset } = await searchParams;
  // On a partner's own address people join by invitation only; there is no free sign-up there.
  const onPartner = await onPartnerAddress();
  return (
    <AuthFrame>
      <form action={signIn} className="card" style={{ width: "100%", maxWidth: 400, display: "flex", flexDirection: "column", gap: 14 }}>
        <h1 style={{ margin: 0, fontSize: "1.4rem" }}>{(await hostBrand())?.signInHeading || DEFAULT_SIGN_IN_HEADING}</h1>
        {reset ? <p role="status" style={{ margin: 0 }}>Your password was changed. Sign in with the new one.</p> : null}
        {error ? <p className="error" role="alert">That email and password don't match.</p> : null}
        <label className="field">Email<input name="email" type="email" autoComplete="email" required /></label>
        <label className="field">Password<input name="password" type="password" autoComplete="current-password" required /></label>
        <button className="btn primary" type="submit">Sign in</button>
        <div className="auth-links">
          <a href="/forgot-password">Forgot password?</a>
          {onPartner ? null : <span className="muted">New here? <a href="/sign-up">Start free</a></span>}
        </div>
      </form>
    </AuthFrame>
  );
}
