// Choosing a new password from the emailed link. The link has already been checked by sign-in (one use,
// 1 hour); a bad or old link arrives here with ?error=INVALID_TOKEN.
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";

async function reset(form: FormData) {
  "use server";
  const token = String(form.get("token") ?? "");
  const password = String(form.get("password") ?? "");
  if (password.length < 10) redirect(`/reset-password?token=${encodeURIComponent(token)}&error=short`);
  if (password !== String(form.get("confirm") ?? "")) redirect(`/reset-password?token=${encodeURIComponent(token)}&error=match`);
  try {
    await auth().api.resetPassword({ body: { newPassword: password, token }, headers: await headers() });
  } catch {
    redirect("/reset-password?error=INVALID_TOKEN");
  }
  redirect("/sign-in?reset=1");
}

const ERRORS: Record<string, string> = {
  short: "Use at least 10 characters.",
  match: "The two passwords don't match.",
};

export default async function ResetPassword({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const { token, error } = await searchParams;
  const box = { width: "100%", maxWidth: 400, display: "flex", flexDirection: "column" as const, gap: 14 };
  if (!token || error === "INVALID_TOKEN") {
    return (
      <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
        <div className="card" style={box}>
          <h1 style={{ margin: 0, fontSize: 22 }}>This link can't be used</h1>
          <p className="muted" style={{ margin: 0 }}>Reset links work once and for 1 hour. Ask for a new one.</p>
          <a className="btn primary" href="/forgot-password">Send a new link</a>
        </div>
      </main>
    );
  }
  return (
    <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <form action={reset} className="card" style={box}>
        <h1 style={{ margin: 0, fontSize: 22 }}>Choose a new password</h1>
        {error && ERRORS[error] ? <p className="error" role="alert" style={{ margin: 0 }}>{ERRORS[error]}</p> : null}
        <input type="hidden" name="token" value={token} />
        <label className="field">New password (10+ characters)<input name="password" type="password" autoComplete="new-password" minLength={10} required /></label>
        <label className="field">Type it again<input name="confirm" type="password" autoComplete="new-password" minLength={10} required /></label>
        <button className="btn primary" type="submit">Save new password</button>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>You'll be signed out on your other devices.</p>
      </form>
    </main>
  );
}
