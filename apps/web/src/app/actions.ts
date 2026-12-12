"use server";
// Actions the app shell calls from the browser.
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";

export async function signOut() {
  try {
    await auth().api.signOut({ headers: await headers() });
  } catch {
    // Already signed out or the session expired: either way, go to sign-in.
  }
  redirect("/sign-in");
}
