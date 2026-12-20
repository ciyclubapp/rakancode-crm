import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { makeDb, closeDbs } from "./db";
import {
  withBrand, createBrand, loadAccess, connectMetaPages, listMetaPages, listPageForms, setFormPipeline, parseLeadgenWebhook,
  recordLeadgen, processLeadEvent, dueLeadEvents, fetchRecentFormLeads, disconnectMetaPage, disconnectMetaPages, stageMetaPages, stagedPages,
  connectStagedPages, updateSource, addSource, leadFromMeta, leadAdsProblems,
  LeadAdsError, type Database, type MetaLeadsConfig,
} from "../src";

let db: Database;
let brand: Awaited<ReturnType<typeof createBrand>>;
let other: Awaited<ReturnType<typeof createBrand>>;
const TODAY = new Date().toISOString().slice(0, 10);
const KEY = "k".repeat(40);
const B2C = "111111111", B2B = "222222222", FORM_C = "333333331", FORM_B = "333333332";
afterAll(closeDbs);

const accessOf = (b: typeof brand, userId = b.ownerId) =>
  withBrand(db, { brandId: b.brandId, userId }, async (tx) => (await loadAccess(tx, b.brandId, userId, TODAY))!);

/** A stand-in for graph.facebook.com. */
function fakeMeta(opts: { leadFails?: number; brokenToken?: boolean } = {}) {
  const calls: string[] = [];
  let leadFails = opts.leadFails ?? 0;
  const f = (async (url: string | URL, init?: RequestInit) => {
    const u = new URL(String(url));
    const path = u.pathname.replace(/^\/v[0-9.]+\//, "");
    const auth = (init?.headers as Record<string, string>)?.authorization ?? "";
    calls.push(`${init?.method ?? "GET"} ${path}`);
    const json = (status: number, b: unknown) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
    if (path === "oauth/access_token") {
      if (u.searchParams.get("grant_type") === "fb_exchange_token") return json(200, { access_token: "LONG-USER-TOKEN" });
      return u.searchParams.get("code") === "good-code" ? json(200, { access_token: "USER-TOKEN" }) : json(400, { error: { message: "bad code", code: 100 } });
    }
    if (path === "me/accounts") {
      if (auth !== "Bearer LONG-USER-TOKEN") return json(401, { error: { message: "no", code: 190 } });
      return json(200, { data: [
        { id: B2C, name: "CIY.Club Malaysia", access_token: "PAGE-TOKEN-C", tasks: ["ADVERTISE", "ANALYZE", "MANAGE"] },
        { id: B2B, name: "Coding Robotics AI Education Franchise", access_token: "PAGE-TOKEN-B", tasks: ["ADVERTISE"] },
        { id: "444444444", name: "Someone else's page", access_token: "PAGE-TOKEN-X", tasks: ["ANALYZE"] },
      ] });
    }
    if (path.endsWith("/subscribed_apps")) return json(200, { success: true });
    if (path === `${B2C}/leadgen_forms`) return json(200, { data: [{ id: FORM_C, name: "Trial class (parents)", status: "ACTIVE", leads_count: 120 }] });
    if (path === `${FORM_B}/leads`) return json(200, { data: [{ id: "555000001" }, { id: "555000002" }] });
    if (/^555[0-9]+$/.test(path)) {
      if (opts.brokenToken) return json(400, { error: { message: "Error validating access token", code: 190 } });
      if (leadFails > 0) { leadFails--; return json(500, { error: { message: "Temporary error", code: 2 } }); }
      const n = path.slice(-2);
      return json(200, {
        id: path, created_time: "2026-12-16T10:00:00+0000", ad_name: "Licensing Dec", campaign_name: "B2B leads Dec", platform: "ig",
        field_data: [
          { name: "full_name", values: [`Lead ${n}`] }, { name: "phone_number", values: [`+6012345${n.padStart(4, "0")}`] },
          { name: "email", values: [`lead${n}@example.com`] }, { name: "which_state_are_you_in?", values: ["Selangor"] },
        ],
      });
    }
    return json(404, { error: { message: `unknown ${path}` } });
  }) as typeof fetch;
  const cfg: MetaLeadsConfig = { appId: "5173504279543369", appSecret: "app-secret", tokenKey: KEY, graphVersion: "v25.0", fetch: f, base: "https://graph.test" };
  return { calls, cfg };
}

const hook = (pageId: string, formId: string, leadgenId: string) => ({
  object: "page", entry: [{ id: pageId, time: 1, changes: [{ field: "leadgen", value: { page_id: pageId, form_id: formId, leadgen_id: leadgenId, ad_id: "666000001", created_time: 1 } }] }],
});

beforeAll(async () => {
  db = await makeDb();
  brand = await createBrand(db, { owner: { email: "owner@la.test", name: "LA Owner" }, brand: { name: "LA Co", slug: "la-co", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
  other = await createBrand(db, { owner: { email: "owner@la2.test", name: "LA2 Owner" }, brand: { name: "LA2 Co", slug: "la2-co", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
}, 120_000);

describe("Meta Instant Forms", () => {
  it("reads answers: name, phone, email, other answers and where the lead came from", () => {
    const m = leadFromMeta({ id: "1", ad_name: "Ad A", campaign_name: "Camp", platform: "fb", field_data: [
      { name: "full_name", values: ["Aisyah Rahman"] }, { name: "phone_number", values: ["+60123456789"] }, { name: "email", values: ["A@x.com"] },
      { name: "child's_age", values: ["9"] }] });
    expect(m).toMatchObject({ name: "Aisyah Rahman", phone: "+60123456789", email: "A@x.com" });
    expect(m.fields).toMatchObject({ child_s_age: "9", ad_name: "Ad A", ad_campaign: "Camp", ad_platform: "Facebook" });
  });

  it("connects the Pages the person may advertise on, with their tokens sealed", async () => {
    const { cfg, calls } = fakeMeta();
    await expect(connectMetaPages(db, await accessOf(brand), "bad-code", cfg)).rejects.toThrow();
    const r = await connectMetaPages(db, await accessOf(brand), "good-code", cfg);
    expect(r.map((p) => [p.pageId, p.outcome])).toEqual([[B2C, "connected"], [B2B, "connected"], ["444444444", "no_access"]]);
    expect(calls).toContain(`POST ${B2C}/subscribed_apps`);
    const stored = await withBrand(db, { brandId: brand.brandId }, (tx) => tx.query<{ token_cipher: string }>("SELECT token_cipher FROM meta_pages WHERE brand_id = $1", [brand.brandId]));
    expect(stored).toHaveLength(2);
    expect(stored.every((s) => !s.token_cipher.includes("PAGE-TOKEN"))).toBe(true);
    // Another brand can't take the same Pages, and doesn't see them.
    const o = await connectMetaPages(db, await accessOf(other), "good-code", cfg);
    expect(o.filter((p) => p.outcome === "elsewhere")).toHaveLength(2);
    expect(await withBrand(db, { brandId: other.brandId }, (tx) => listMetaPages(tx, other.brandId))).toHaveLength(0);
  });

  it("a lead from a form with no pipeline waits, and arrives once the form is given one", async () => {
    const { cfg } = fakeMeta();
    const a = await accessOf(brand);
    const pages = await withBrand(db, { brandId: brand.brandId }, (tx) => listMetaPages(tx, brand.brandId));
    const c = pages.find((p) => p.page_id === B2C)!;
    const forms = await listPageForms(db, a, c.id, cfg);
    expect(forms).toEqual([expect.objectContaining({ formId: FORM_C, name: "Trial class (parents)", pipelineKey: null })]);

    const changes = parseLeadgenWebhook(hook(B2C, FORM_C, "555000010"));
    expect(changes).toHaveLength(1);
    expect(parseLeadgenWebhook({ object: "page", entry: [{ changes: [{ field: "feed", value: {} }] }] })).toHaveLength(0);
    const first = await recordLeadgen(db, changes);
    expect(first.queued).toHaveLength(0);                        // waiting: no pipeline yet
    expect((await listPageForms(db, a, c.id, cfg))[0]!.waiting).toBe(1);

    await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) =>
      setFormPipeline(tx, a, { pageId: B2C, formId: FORM_C, formName: "Trial class (parents)", pipelineKey: "leads" }));
    const due = await dueLeadEvents(db);
    expect(due.filter((d) => d.brandId === brand.brandId)).toHaveLength(1);
    const leadId = await processLeadEvent(db, due[0]!.brandId, due[0]!.eventId, cfg);
    expect(leadId).toBeTruthy();
    const lead = (await withBrand(db, { brandId: brand.brandId }, (tx) => tx.query<{ name: string; phone: string; fields: Record<string, unknown>; kind: string }>(
      "SELECT l.name, l.phone, l.fields, s.kind FROM leads l JOIN lead_sources s ON s.id = l.source_id WHERE l.id = $1", [leadId])))[0]!;
    expect(lead).toMatchObject({ name: "Lead 10", phone: "60123450010", kind: "meta_lead_ads" });
    expect(JSON.stringify(lead.fields)).toContain("Selangor");
    expect(JSON.stringify(lead.fields)).toContain("Instagram");

    // Meta sends the same lead again: nothing new.
    expect((await recordLeadgen(db, changes)).queued).toHaveLength(0);
    // Unknown Pages are ignored.
    expect((await recordLeadgen(db, parseLeadgenWebhook(hook("999999999", FORM_C, "555000011")))).skipped).toBe(1);
  });

  it("a fetch that fails is retried later; a broken Page token asks for reconnecting", async () => {
    const a = await accessOf(brand);
    await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) =>
      setFormPipeline(tx, a, { pageId: B2B, formId: FORM_B, formName: "Licensing application", pipelineKey: "leads" }));
    const flaky = fakeMeta({ leadFails: 1 });
    const q = (await recordLeadgen(db, parseLeadgenWebhook(hook(B2B, FORM_B, "555000020")))).queued;
    expect(q).toHaveLength(1);
    expect(await processLeadEvent(db, q[0]!.brandId, q[0]!.eventId, flaky.cfg)).toBeNull();
    const ev = (await withBrand(db, { brandId: brand.brandId }, (tx) => tx.query<{ status: string; tries: number; last_error: string }>(
      "SELECT status, tries, last_error FROM meta_lead_events WHERE id = $1", [q[0]!.eventId])))[0]!;
    expect(ev).toMatchObject({ status: "pending", tries: 1 });
    await withBrand(db, { brandId: brand.brandId }, (tx) => tx.query("UPDATE meta_lead_events SET next_try_at = now() WHERE id = $1", [q[0]!.eventId]));
    expect(await processLeadEvent(db, q[0]!.brandId, q[0]!.eventId, flaky.cfg)).toBeTruthy();

    const broken = fakeMeta({ brokenToken: true });
    const q2 = (await recordLeadgen(db, parseLeadgenWebhook(hook(B2B, FORM_B, "555000021")))).queued;
    expect(await processLeadEvent(db, q2[0]!.brandId, q2[0]!.eventId, broken.cfg)).toBeNull();
    const page = (await withBrand(db, { brandId: brand.brandId }, (tx) => listMetaPages(tx, brand.brandId))).find((p) => p.page_id === B2B)!;
    expect(page.status).toBe("needs_reconnect");
    expect((await withBrand(db, { brandId: brand.brandId }, (tx) => leadAdsProblems(tx, brand.brandId))).retrying).toBe(1);
    // Connecting again fixes the Page; the waiting lead comes in on the next try.
    const ok = fakeMeta();
    await connectMetaPages(db, a, "good-code", ok.cfg);
    await withBrand(db, { brandId: brand.brandId }, (tx) => tx.query("UPDATE meta_lead_events SET next_try_at = now() WHERE id = $1", [q2[0]!.eventId]));
    expect(await processLeadEvent(db, q2[0]!.brandId, q2[0]!.eventId, ok.cfg)).toBeTruthy();
  });

  it("brings in a form's recent leads, skipping ones already in", async () => {
    const { cfg } = fakeMeta();
    const r = await fetchRecentFormLeads(db, await accessOf(brand), FORM_B, 30, cfg);
    expect(r).toEqual({ found: 2, added: 2 });
    expect(await fetchRecentFormLeads(db, await accessOf(brand), FORM_B, 30, cfg)).toEqual({ found: 2, added: 0 });
  });

  it("only people who manage lead sources can connect; disconnecting stops the Page's leads", async () => {
    const { cfg } = fakeMeta();
    const a = await accessOf(brand);
    // A Sales person can't.
    const fake = { ...a, isOwner: false, isSuperAdmin: false, grants: [{ role: "sales", permissions: ["leads.view_own"], scope: { type: "brand" as const } }] } as unknown as typeof a;
    await expect(connectMetaPages(db, fake, "good-code", cfg)).rejects.toThrow(LeadAdsError);
    const page = (await withBrand(db, { brandId: brand.brandId }, (tx) => listMetaPages(tx, brand.brandId))).find((p) => p.page_id === B2B)!;
    await disconnectMetaPage(db, a, page.id, cfg);
    expect((await recordLeadgen(db, parseLeadgenWebhook(hook(B2B, FORM_B, "555000030")))).skipped).toBe(1);
    const closed = await withBrand(db, { brandId: brand.brandId }, (tx) => tx.query<{ active: boolean }>("SELECT active FROM lead_sources WHERE meta_form_id = $1", [FORM_B]));
    expect(closed[0]!.active).toBe(false);
    // Every change was audited.
    const log = await withBrand(db, { brandId: brand.brandId }, (tx) => tx.query<{ action: string }>("SELECT action FROM audit_log WHERE entity = 'meta_page'"));
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(["connect", "disconnect"]));
  });

  it("lets the person choose which Pages to connect, and disconnect several at once", async () => {
    const { cfg, calls } = fakeMeta();
    const a = await accessOf(brand);
    // Disconnect everything in one go (also covers the bulk button).
    const all = await withBrand(db, { brandId: brand.brandId }, (tx) => listMetaPages(tx, brand.brandId));
    const r0 = await disconnectMetaPages(db, a, all.map((p) => p.id), cfg);
    expect(r0).toEqual({ done: all.length, failed: 0 });
    expect(await withBrand(db, { brandId: brand.brandId }, (tx) => listMetaPages(tx, brand.brandId))).toHaveLength(0);
    await expect(disconnectMetaPages(db, a, [], cfg)).rejects.toThrow(LeadAdsError);

    // Facebook shares three Pages; nothing is connected until the person chooses.
    calls.length = 0;
    await expect(stageMetaPages(db, a, "bad-code", cfg)).rejects.toThrow();
    const s = await stageMetaPages(db, a, "good-code", cfg);
    expect(s.count).toBe(3);
    expect(calls.some((c) => c.endsWith("/subscribed_apps"))).toBe(false);
    expect(await withBrand(db, { brandId: brand.brandId }, (tx) => listMetaPages(tx, brand.brandId))).toHaveLength(0);
    const shown = await stagedPages(db, a, s.sessionId, cfg);
    expect(shown.map((p) => [p.pageId, p.state])).toEqual([[B2C, "new"], [B2B, "new"], ["444444444", "no_access"]].sort((x, y) => (shown.find((p) => p.pageId === x[0])!.name).localeCompare(shown.find((p) => p.pageId === y[0])!.name)));
    // Page tokens are sealed in the waiting list.
    const raw = await withBrand(db, { brandId: brand.brandId }, (tx) => tx.query<{ payload_cipher: string }>("SELECT payload_cipher FROM meta_connect_sessions WHERE id = $1", [s.sessionId]));
    expect(raw[0]!.payload_cipher.includes("PAGE-TOKEN")).toBe(false);

    // Another brand's owner can't use this list.
    await expect(stagedPages(db, await accessOf(other), s.sessionId, cfg)).rejects.toThrow(LeadAdsError);
    // Nothing ticked is refused; only the ticked Page is connected.
    await expect(connectStagedPages(db, a, s.sessionId, [], cfg)).rejects.toThrow(LeadAdsError);
    const done = await connectStagedPages(db, a, s.sessionId, [B2B], cfg);
    expect(done.map((p) => [p.pageId, p.outcome])).toEqual([[B2B, "connected"]]);
    expect(calls.filter((c) => c.endsWith("/subscribed_apps"))).toEqual([`POST ${B2B}/subscribed_apps`]);
    const mine = await withBrand(db, { brandId: brand.brandId }, (tx) => listMetaPages(tx, brand.brandId));
    expect(mine.map((p) => p.page_id)).toEqual([B2B]);
    expect((await stagedPages(db, a, s.sessionId, cfg)).find((p) => p.pageId === B2B)!.state).toBe("connected");

    // The waiting list expires.
    await withBrand(db, { brandId: brand.brandId }, (tx) => tx.query("UPDATE meta_connect_sessions SET expires_at = now() - interval '1 minute' WHERE id = $1", [s.sessionId]));
    await expect(stagedPages(db, a, s.sessionId, cfg)).rejects.toThrow(/expired/);
  });

  it("a source's name and info can be edited, and only by its own brand", async () => {
    const a = await accessOf(brand);
    const actor = { type: "user" as const, id: brand.ownerId };
    const pl = await withBrand(db, { brandId: brand.brandId }, (tx) => tx.query<{ key: string }>("SELECT key FROM pipelines WHERE brand_id = $1 AND active ORDER BY position", [brand.brandId]));
    const id = await withBrand(db, { brandId: brand.brandId, userId: a.userId }, (tx) => addSource(tx, brand.brandId, { key: "edit-me", name: "Old name", kind: "form", pipelineKey: pl[0]!.key, site: "old.example" }, actor));
    await withBrand(db, { brandId: brand.brandId, userId: a.userId }, (tx) => updateSource(tx, brand.brandId, id, { name: "  New name ", site: "new.example", pipelineKey: pl[pl.length - 1]!.key }, actor));
    const row = await withBrand(db, { brandId: brand.brandId }, (tx) => tx.query<{ name: string; site: string; key: string }>("SELECT name, site, key FROM lead_sources WHERE id = $1", [id]));
    expect(row[0]).toMatchObject({ name: "New name", site: "new.example", key: "edit-me" });
    await expect(withBrand(db, { brandId: brand.brandId, userId: a.userId }, (tx) => updateSource(tx, brand.brandId, id, { name: " ", site: null }, actor))).rejects.toThrow();
    await expect(withBrand(db, { brandId: other.brandId, userId: other.ownerId }, (tx) => updateSource(tx, other.brandId, id, { name: "Hijack", site: null }, { type: "user", id: other.ownerId }))).rejects.toThrow(/not found/);
    const n = await withBrand(db, { brandId: brand.brandId }, (tx) => tx.query<{ c: number }>("SELECT count(*)::int AS c FROM audit_log WHERE entity_id = $1 AND action = 'update'", [id]));
    expect(n[0]!.c).toBe(1);
  });
});
