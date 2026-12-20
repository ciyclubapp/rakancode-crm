// "Connect Facebook Pages" without a pop-up (decision 0012). Some browsers block Facebook's pop-up, so the
// button sends the person to this address: we go to Facebook's sign-in page, and Facebook comes back here
// with a one-off code. A random "state" kept in a cookie proves that the person who comes back is the one who left.
//   GET /api/meta/connect                  -> to Facebook
//   GET /api/meta/connect?code=…&state=…   -> connect the Pages, then back to Lead sources
import { NextResponse } from "next/server";
import { connectMetaPages } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireWritableContext, allowed, ReadOnlyBrand } from "@/lib/context";
import { metaLeadsConfig, metaLeadsSettings } from "@/lib/metaLeads";

const COOKIE = "meta_connect_state";

function back(origin: string, ok: boolean, text: string) {
  const u = new URL("/sources", origin);
  u.searchParams.set("meta", ok ? "ok" : "error");
  u.searchParams.set("msg", text.slice(0, 400));
  const res = NextResponse.redirect(u, 303);
  res.cookies.set(COOKIE, "", { path: "/api/meta/connect", maxAge: 0 });
  return res;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const origin = url.origin;
  const redirectUri = `${origin}/api/meta/connect`;

  let c;
  try {
    c = await requireWritableContext();
  } catch (e) {
    if (e instanceof ReadOnlyBrand) return back(origin, false, e.message);
    throw e; // not signed in: requireContext redirects to the sign-in page
  }
  if (!allowed(c, "sources.manage")) return back(origin, false, "You can't manage lead sources.");
  const cfg = metaLeadsConfig();
  const pub = metaLeadsSettings();
  if (!cfg || !pub) return back(origin, false, "Facebook Instant Forms aren't set up on this server yet.");

  const code = url.searchParams.get("code");
  const denied = url.searchParams.get("error");

  // Coming back from Facebook.
  if (code || denied) {
    const want = (req.headers.get("cookie") ?? "").split(/;\s*/).find((x) => x.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    const got = url.searchParams.get("state");
    if (!want || !got || want !== got) return back(origin, false, "That Facebook sign-in didn't start here, so nothing was changed. Please try again.");
    if (denied || !code) return back(origin, false, "Facebook sign-in was cancelled. Nothing was changed.");
    try {
      const r = await connectMetaPages(database(), c.access, code.slice(0, 2000), cfg, redirectUri);
      const done = r.filter((p) => p.outcome === "connected").map((p) => p.name);
      const notes = [
        ...r.filter((p) => p.outcome === "elsewhere").map((p) => `${p.name} is already connected to another workspace`),
        ...r.filter((p) => p.outcome === "no_access").map((p) => `${p.name} skipped: you need to be able to advertise on it`),
      ];
      if (!done.length) return back(origin, false, notes.join(". ") || "No Pages were connected.");
      return back(origin, true, `Connected: ${done.join(", ")}.${notes.length ? ` ${notes.join(". ")}.` : ""} Now choose a pipeline for each form.`);
    } catch (e) {
      console.error("connect pages (redirect) failed", e instanceof Error ? e.message : String(e));
      return back(origin, false, e instanceof Error && e.name !== "Error" ? e.message : "Something went wrong. Please try again.");
    }
  }

  // Going to Facebook.
  const state = crypto.randomUUID().replace(/-/g, "");
  const dialog = new URL(`https://www.facebook.com/${pub.graphVersion}/dialog/oauth`);
  dialog.searchParams.set("client_id", pub.appId);
  dialog.searchParams.set("redirect_uri", redirectUri);
  dialog.searchParams.set("state", state);
  dialog.searchParams.set("config_id", pub.configId);
  dialog.searchParams.set("response_type", "code");
  dialog.searchParams.set("override_default_response_type", "true");
  const res = NextResponse.redirect(dialog, 303);
  res.cookies.set(COOKIE, state, { path: "/api/meta/connect", maxAge: 600, httpOnly: true, secure: true, sameSite: "lax" });
  return res;
}
