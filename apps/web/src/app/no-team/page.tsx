import { signOut } from "@/app/actions";

export default function NoTeam() {
  return (
    <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div className="card" style={{ maxWidth: 460, display: "flex", flexDirection: "column", gap: 12 }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>You're not part of a team right now</h1>
        <p className="muted" style={{ margin: 0 }}>Your access was removed or has ended. If this is a mistake, ask your manager to invite you again.</p>
        <form action={signOut}><button className="btn" type="submit" style={{ width: "100%" }}>Sign out</button></form>
        <a className="btn" href="/sign-up?step=brand">Start your own workspace instead</a>
      </div>
    </main>
  );
}
