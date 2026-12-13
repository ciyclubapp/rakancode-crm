// Which brand's address this page was opened on (white label), read once per request from the Host header.
import { cache } from "react";
import { headers } from "next/headers";
import { withBrand, lookForHost, type HostLook } from "@rakancode/core";
import { database } from "./db";
import { appEnv } from "./env";

export const hostBrand = cache(async (): Promise<HostLook | null> => {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  try { return await withBrand(database(), {}, (tx) => lookForHost(tx, host)); } catch { return null; }
});

/**
 * A partner's own address (white label: invitation only, no Rakancode). Rakancode's main address
 * (APP_URL) is never one, even though it shows the Rakancode brand's logo.
 */
export async function onPartnerAddress(): Promise<boolean> {
  if (!(await hostBrand())) return false;
  const h = await headers();
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").toLowerCase();
  let main = "";
  try { main = new URL(appEnv().APP_URL).host.toLowerCase(); } catch { /* no APP_URL */ }
  return host !== main;
}
