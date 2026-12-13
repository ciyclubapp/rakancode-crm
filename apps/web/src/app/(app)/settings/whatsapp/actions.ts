"use server";
// The brand's own WhatsApp numbers (decision 0009, "Who connects numbers"): people with "Manage WhatsApp
// numbers" add numbers to link by QR, link and unlink them. Every action is in the brand's audit log.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { withBrand, brandAddLinkedNumber, brandLinkedNumber, connectWithEmbeddedSignup, setAutopilot, MikaUnavailable, ChannelError, GatewayError, MetaError, type LinkMethod } from "@rakancode/core";
import { appEnv } from "@/lib/env";
import { embeddedSignupSettings } from "@/lib/whatsapp";
import { database } from "@/lib/db";
import { requireContext, requireWritableContext, ReadOnlyBrand } from "@/lib/context";
import { gatewayApi } from "@/lib/gateway";
import { statusFrom, type LinkStatus } from "@/lib/linkStatus";

const NO_GATEWAY = "Linking by QR isn't switched on on this server yet.";

type AddResult = { message?: string; values?: Record<string, string> };

export async function addLinkedNumberAction(_prev: AddResult | null, form: FormData): Promise<AddResult> {
  const values = Object.fromEntries(["display_name", "phone", "pipeline", "risk"].map((k) => [k, String(form.get(k) ?? "")]));
  const r = await addLinked(form);
  return r ? { ...r, values } : {};
}

async function addLinked(form: FormData): Promise<{ message?: string } | null> {
  let c;
  try { c = await requireWritableContext(); } catch (e) { if (e instanceof ReadOnlyBrand) return { message: e.message }; throw e; }
  if (form.get("risk") !== "on") return { message: "Tick the box to confirm you accept the risk of linking by QR." };
  const v = (k: string) => String(form.get(k) ?? "").trim();
  let id: string;
  try {
    id = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) =>
      brandAddLinkedNumber(tx, c.access, { displayName: v("display_name") || "WhatsApp", phone: v("phone"), pipelineKey: v("pipeline") || null }));
  } catch (e) {
    if (e instanceof ChannelError) return { message: e.message };
    if (e instanceof Error && /never be linked/.test(e.message)) return { message: "This number must never be linked by QR." };
    throw e;
  }
  revalidatePath("/settings");
  redirect(`/settings/whatsapp/${id}`);
}

export async function brandStartLinkAction(accountId: string, _prev: LinkStatus | null, form: FormData): Promise<LinkStatus> {
  let c;
  try { c = await requireWritableContext(); } catch (e) { if (e instanceof ReadOnlyBrand) return { ok: false, message: e.message }; throw e; }
  const gw = gatewayApi();
  if (!gw) return { ok: false, message: NO_GATEWAY };
  const method: LinkMethod = form.get("method") === "code" ? "code" : "qr";
  try {
    const row = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => brandLinkedNumber(tx, c.access, accountId, "link"));
    return statusFrom(await gw.link(accountId, row.phone, method));
  } catch (e) {
    if (e instanceof ChannelError || e instanceof GatewayError) return { ok: false, message: e.message };
    throw e;
  }
}

export async function brandLinkStatusAction(accountId: string): Promise<LinkStatus> {
  const c = await requireContext();
  let row;
  try {
    row = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => brandLinkedNumber(tx, c.access, accountId, "view"));
  } catch (e) {
    if (e instanceof ChannelError) return { ok: false, message: e.message };
    throw e;
  }
  const gw = gatewayApi();
  if (!gw) return { ok: true, state: row.link_state ?? "unlinked", detail: row.link_detail ?? undefined };
  try { return await statusFrom(await gw.view(accountId)); }
  catch (e) { return { ok: false, state: row.link_state ?? "unlinked", message: e instanceof Error ? e.message : "The gateway isn't reachable." }; }
}

export async function brandUnlinkAction(accountId: string, _prev: LinkStatus | null, _form: FormData): Promise<LinkStatus> {
  let c;
  try { c = await requireWritableContext(); } catch (e) { if (e instanceof ReadOnlyBrand) return { ok: false, message: e.message }; throw e; }
  const gw = gatewayApi();
  if (!gw) return { ok: false, message: NO_GATEWAY };
  try {
    await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => brandLinkedNumber(tx, c.access, accountId, "unlink"));
    await gw.unlink(accountId);
  } catch (e) {
    if (e instanceof ChannelError || e instanceof GatewayError) return { ok: false, message: e.message };
    throw e;
  }
  revalidatePath("/settings");
  return { ok: true, state: "unlinked", message: "Unlinked. The phone no longer lists this device." };
}

export type ConnectResult = { ok: boolean; message: string };

/**
 * "Connect WhatsApp": the browser finished Meta's Embedded Signup pop-up and sends the code and the chosen
 * number's IDs. The code lives 30 seconds, so this runs straight away. Only public IDs and the one-off code
 * come from the browser; the app secret and the token never go to it.
 */
export async function connectOfficialNumberAction(input: { code: string; wabaId: string; phoneNumberId: string; businessId?: string | null; event?: string | null; pipeline?: string | null }): Promise<ConnectResult> {
  let c;
  try { c = await requireWritableContext(); } catch (e) { if (e instanceof ReadOnlyBrand) return { ok: false, message: e.message }; throw e; }
  const env = appEnv();
  const settings = embeddedSignupSettings();
  if (!settings) return { ok: false, message: "Connect WhatsApp isn't set up on this server yet." };
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  try {
    await connectWithEmbeddedSignup(database(), c.access, {
      code: str(input.code, 2000), wabaId: str(input.wabaId, 30), phoneNumberId: str(input.phoneNumberId, 30),
      businessId: str(input.businessId, 30) || null, event: str(input.event, 60) || null, pipelineKey: str(input.pipeline, 60) || null,
    }, {
      appId: settings.appId, appSecret: env.WHATSAPP_APP_SECRET!, tokenKey: env.WHATSAPP_TOKEN_KEY!, graphVersion: settings.graphVersion,
      base: env.ENVIRONMENT === "local" && process.env.WHATSAPP_API_BASE ? process.env.WHATSAPP_API_BASE : undefined,
    });
  } catch (e) {
    if (e instanceof ChannelError || e instanceof MetaError) return { ok: false, message: e.message };
    console.error("connect whatsapp failed", e instanceof Error ? e.message : String(e));
    return { ok: false, message: "Something went wrong while connecting. Please try again." };
  }
  revalidatePath("/settings");
  return { ok: true, message: "Connected. New chats on this number now arrive in the Inbox." };
}

/** Mika autopilot on or off for one number (decision 0008, "Autopilot"). */
export async function setAutopilotAction(accountId: string, on: boolean): Promise<{ ok: boolean; message?: string }> {
  let c;
  try { c = await requireWritableContext(); } catch (e) { if (e instanceof ReadOnlyBrand) return { ok: false, message: e.message }; throw e; }
  if (on && !appEnv().ANTHROPIC_API_KEY) return { ok: false, message: "Mika isn't switched on on this server yet (the AI key hasn't been added)." };
  try {
    await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => setAutopilot(tx, c.access, accountId, on));
  } catch (e) {
    if (e instanceof ChannelError || e instanceof MikaUnavailable) return { ok: false, message: e.message };
    throw e;
  }
  revalidatePath("/settings");
  return { ok: true };
}
