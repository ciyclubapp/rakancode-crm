// Which brand's address this page was opened on (white label), read once per request from the Host header.
import { cache } from "react";
import { headers } from "next/headers";
import { withBrand, lookForHost, type HostLook } from "@rakancode/core";
import { database } from "./db";

export const hostBrand = cache(async (): Promise<HostLook | null> => {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  try { return await withBrand(database(), {}, (tx) => lookForHost(tx, host)); } catch { return null; }
});
