import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";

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
  return (
    <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <form action={signIn} className="card" style={{ width: "100%", maxWidth: 400, display: "flex", flexDirection: "column", gap: 14 }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>Sign in to Rakancode</h1>
        {reset ? <p role="status" style={{ margin: 0 }}>Your password was changed. Sign in with the new one.</p> : null}
        {error ? <p className="error" role="alert">That email and password don't match.</p> : null}
        <label className="field">Email<input name="email" type="email" autoComplete="email" required /></label>
        <label className="field">Password<input name="password" type="password" autoComplete="current-password" required /></label>
        <button className="btn primary" type="submit">Sign in</button>
        <a href="/forgot-password" style={{ fontSize: 14 }}>Forgot password?</a>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>New here? <a href="/sign-up">Start free</a></p>
      </form>
    </main>
  );
}
