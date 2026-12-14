import { AuthFrame } from "@/components/AuthFrame";
// Forgot password: always the same answer, whether or not the email has an account.
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { withBrand, allowEmailRequest } from "@rakancode/core";
import { auth } from "@/lib/auth";
import { database } from "@/lib/db";
import { appEnv } from "@/lib/env";
import { requestOrigin } from "@/lib/emailBrand";

async function requestReset(form: FormData) {
  "use server";
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) redirect("/forgot-password?error=email");
  const h = await headers();
  const ip = h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const allowed = await withBrand(database(), {}, (tx) => allowEmailRequest(tx, "password_reset", email, ip));
  if (allowed) {
    try {
      // Come back to the address the person is on (their brand's own address), if this deployment answers on it.
      const origin = await requestOrigin();
      const env = appEnv();
      const trusted = [env.APP_URL, ...(env.TRUSTED_ORIGINS ?? "").split(",").map((o) => o.trim())].filter(Boolean);
      const redirectTo = origin && trusted.includes(origin) ? `${origin}/reset-password` : "/reset-password";
      await auth().api.requestPasswordReset({ body: { email, redirectTo }, headers: h });
    } catch (e) {
      // Never tell the visitor; keep the reason for us.
      console.error("password reset email failed", e instanceof Error ? e.message : String(e));
    }
  }
  redirect("/forgot-password?sent=1");
}

export default async function ForgotPassword({ searchParams }: { searchParams: Promise<{ sent?: string; error?: string }> }) {
  const { sent, error } = await searchParams;
  return (
    <AuthFrame>
      <form action={requestReset} className="card" style={{ width: "100%", maxWidth: 400, display: "flex", flexDirection: "column", gap: 14 }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>Forgot your password?</h1>
        {sent ? (
          <p role="status" style={{ margin: 0 }}>If there's an account for that email, a link to reset the password is on its way. It works once, for 1 hour. Check your spam folder if it doesn't arrive in a few minutes.</p>
        ) : (
          <>
            <p className="muted" style={{ margin: 0 }}>Enter your email and we'll send you a link to choose a new password.</p>
            {error ? <p className="error" role="alert" style={{ margin: 0 }}>Please enter a valid email.</p> : null}
            <label className="field">Email<input name="email" type="email" autoComplete="email" required /></label>
            <button className="btn primary" type="submit">Send reset link</button>
          </>
        )}
        <a href="/sign-in" className="muted" style={{ fontSize: 14 }}>← Back to sign in</a>
      </form>
    </AuthFrame>
  );
}
