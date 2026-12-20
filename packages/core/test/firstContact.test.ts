import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { makeDb, closeDbs } from "./db";
import {
  withBrand, createBrand, loadAccess, changePackage, addLinkedNumber, addSource, intakeLead, recordInbound, setFirstContact, firstContactSettings,
  runFollowup, dueFollowups, followupForLead, firstContactFallback,
  type Database, type AiClient, type AiRequest, type AutopilotSend,
} from "../src";

let db: Database;
let masterId: string;
let brand: Awaited<ReturnType<typeof createBrand>>;
let linked: string;
let formSource: string, manualSource: string;
const TODAY = new Date().toISOString().slice(0, 10);
afterAll(closeDbs);

function fakeAi(answers: string[]): AiClient & { asked: AiRequest[] } {
  const asked: AiRequest[] = [];
  return { model: "fake-model", asked, async complete(r) { asked.push(r); return { text: answers.shift() ?? "", model: "fake-model", inputTokens: 100, outputTokens: 20 }; } };
}
function fakeSend(fail = false): AutopilotSend & { sent: { to: string | null; text: string; account: string }[] } {
  const sent: { to: string | null; text: string; account: string }[] = [];
  const f = (async (p, text) => { if (fail) throw new Error("not on WhatsApp"); sent.push({ to: p.to, text, account: p.channelAccountId }); return `wamid.fc${sent.length}${Date.now()}`; }) as AutopilotSend & { sent: typeof sent };
  f.sent = sent;
  return f;
}
const ctx = () => ({ brandId: brand.brandId });
const access = () => withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, async (tx) => (await loadAccess(tx, brand.brandId, brand.ownerId, TODAY))!);
let n = 0;
async function newLead(phone: string, sourceId = formSource) {
  const r = await withBrand(db, ctx(), (tx) => intakeLead(tx, brand.brandId,
    { sourceId, name: `Lead ${++n}`, phone, email: null, countryCode: "MY", fields: { child_age: "9" } }, { type: "system", id: "test" }));
  return r.leadId;
}
const followup = (leadId: string) => withBrand(db, ctx(), (tx) => tx.query<{ id: string; step: number; status: string; stop_reason: string | null }>(
  "SELECT id, step, status, stop_reason FROM lead_followups WHERE lead_id = $1", [leadId])).then((r) => r[0]);
/** Pretends time has passed: the next step is due now. */
const makeDue = (id: string) => withBrand(db, ctx(), (tx) => tx.query("UPDATE lead_followups SET next_at = now() - interval '1 second' WHERE id = $1", [id]));

beforeAll(async () => {
  db = await makeDb();
  brand = await createBrand(db, { owner: { email: "owner@fc.test", name: "FC Owner" }, brand: { name: "CIY.Club", slug: "fc-co", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
  masterId = crypto.randomUUID();
  await withBrand(db, { userId: masterId }, async (tx) => {
    await tx.query("SELECT set_config('app.platform', 'master', true)");
    await tx.query("INSERT INTO users (id, email, name, platform_role) VALUES ($1, 'admin@fc.test', 'Admin', 'master')", [masterId]);
  });
  await changePackage(db, masterId, brand.brandId, "business", "First contact tests");
  linked = await addLinkedNumber(db, masterId, brand.brandId, { displayName: "Parents", phone: "+60 10-302 9630", pipelineKey: "leads" }, "Test number");
  await withBrand(db, { userId: masterId }, async (tx) => {
    await tx.query("SELECT set_config('app.platform', 'master', true)");
    await tx.query("UPDATE channel_accounts SET link_state = 'connected' WHERE id = $1", [linked]);
  });
  await withBrand(db, ctx(), async (tx) => {
    formSource = await addSource(tx, brand.brandId, { key: "fb-parents", name: "Parents form (Facebook)", kind: "meta_lead_ads", pipelineKey: "leads" }, { type: "system", id: "test" });
    manualSource = await addSource(tx, brand.brandId, { key: "by-hand", name: "By hand", kind: "manual", pipelineKey: "leads" }, { type: "system", id: "test" });
  });
}, 120_000);

describe("Mika's first contact", () => {
  it("is off until switched on per pipeline; only people who manage Mika can switch it", async () => {
    const off = await newLead("60122000001");
    expect(await followup(off)).toBeUndefined();
    const a = await access();
    await expect(withBrand(db, ctx(), (tx) => setFirstContact(tx, { ...a, isOwner: false, isSuperAdmin: false, grants: [] } as never, "leads", true))).rejects.toThrow(/can't/);
    await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => setFirstContact(tx, a, "leads", true));
    const s = await withBrand(db, ctx(), (tx) => firstContactSettings(tx, brand.brandId));
    expect(s.find((p) => p.key === "leads")).toMatchObject({ first_contact: true, number: "Parents (+60103029630)" });
  });

  it("only form leads get it, not leads added by hand", async () => {
    expect(await followup(await newLead("60122000002", manualSource))).toBeUndefined();
    expect(await followup(await newLead("60122000003"))).toMatchObject({ step: 0, status: "active" });
  });

  it("Mika writes the first message, then two reminders, then the lead is KIV", async () => {
    const lead = await newLead("60122000010");
    const f = (await followup(lead))!;
    const send = fakeSend();
    const ai = fakeAi([
      JSON.stringify({ reply: "Hi Lead! I'm Mika, CIY.Club's virtual assistant. Thanks for asking about our coding classes. When is a good time for our team to call you?" }),
      JSON.stringify({ reply: "Just checking in. Any questions about the classes?" }),
      JSON.stringify({ reply: "Whenever you're ready, just reply here." }),
    ]);
    expect(await runFollowup(db, ai, send, brand.brandId, f.id)).toMatchObject({ status: "sent", step: 0 });
    expect(send.sent[0]).toMatchObject({ to: "60122000010", account: linked });
    expect(ai.asked[0]!.system).toContain(`introduce yourself exactly as "Mika, CIY.Club's virtual assistant"`);
    expect(ai.asked[0]!.system).toContain("child age: 9");
    // Not due yet: nothing happens.
    expect((await runFollowup(db, ai, send, brand.brandId, f.id)).status).toBe("skipped");
    expect(await withBrand(db, ctx(), (tx) => followupForLead(tx, brand.brandId, lead))).toMatchObject({ step: 1, status: "active" });
    await makeDue(f.id);
    expect(await runFollowup(db, ai, send, brand.brandId, f.id)).toMatchObject({ status: "sent", step: 1 });
    expect(JSON.stringify(ai.asked[1]!.messages)).toContain("I'm Mika");          // she sees her first message
    await makeDue(f.id);
    expect(await runFollowup(db, ai, send, brand.brandId, f.id)).toMatchObject({ status: "sent", step: 2 });
    await makeDue(f.id);
    expect(await runFollowup(db, ai, send, brand.brandId, f.id)).toEqual({ status: "kiv" });
    const l = (await withBrand(db, ctx(), (tx) => tx.query<{ kiv_at: string | null }>("SELECT kiv_at FROM leads WHERE id = $1", [lead])))[0]!;
    expect(l.kiv_at).not.toBeNull();
    expect(send.sent).toHaveLength(3);
    // Each message is in the chat as Mika's, and audited.
    const audit = await withBrand(db, ctx(), (tx) => tx.query<{ action: string }>("SELECT action FROM audit_log WHERE actor_id = 'mika-first-contact' AND action NOT IN ('replied', 'note') ORDER BY at, id"));
    expect(audit.map((x) => x.action)).toEqual(["first_contact", "first_contact_reminder", "first_contact_reminder", "kiv"]);
    // The lead writes back later: no longer KIV.
    await withBrand(db, ctx(), (tx) => recordInbound(tx, brand.brandId, linked, { waMessageId: "wamid.fcback", from: "60122000010", profileName: "Lead", at: new Date(), type: "text", body: "Sorry, I was busy", payload: null }));
    expect((await withBrand(db, ctx(), (tx) => tx.query<{ kiv_at: string | null }>("SELECT kiv_at FROM leads WHERE id = $1", [lead])))[0]!.kiv_at).toBeNull();
  });

  it("stops when the lead replies, or when the team writes", async () => {
    const send = fakeSend();
    const a = await newLead("60122000020");
    const fa = (await followup(a))!;
    await runFollowup(db, fakeAi([JSON.stringify({ reply: "Hi! I'm Mika, CIY.Club's virtual assistant." })]), send, brand.brandId, fa.id);
    await withBrand(db, ctx(), (tx) => recordInbound(tx, brand.brandId, linked, { waMessageId: "wamid.fcr1", from: "60122000020", profileName: "A", at: new Date(), type: "text", body: "Yes, tell me more", payload: null }));
    expect(await followup(a)).toMatchObject({ status: "replied" });

    const b = await newLead("60122000021");
    const fb = (await followup(b))!;
    await runFollowup(db, fakeAi([JSON.stringify({ reply: "Hi! I'm Mika, CIY.Club's virtual assistant." })]), send, brand.brandId, fb.id);
    // Someone from the team sends a message in the chat.
    await withBrand(db, ctx(), async (tx) => {
      const conv = (await tx.query<{ id: string }>("SELECT id FROM conversations WHERE lead_id = $1", [b]))[0]!;
      const m = (await tx.query<{ id: string }>("SELECT id FROM memberships WHERE brand_id = $1 AND is_owner", [brand.brandId]))[0]!;
      await tx.query("INSERT INTO messages (brand_id, conversation_id, direction, type, body, status, sent_by) VALUES ($1, $2, 'out', 'text', 'Hi, Rosy here', 'sent', $3)", [brand.brandId, conv.id, m.id]);
    });
    await makeDue(fb.id);
    expect(await runFollowup(db, fakeAi([]), send, brand.brandId, fb.id)).toMatchObject({ status: "stopped", reason: "team" });
  });

  it("never sends money or grants: a neutral line goes instead; no AI also sends the neutral line", async () => {
    const send = fakeSend();
    const a = await newLead("60122000030");
    const fa = (await followup(a))!;
    await runFollowup(db, fakeAi([JSON.stringify({ reply: "Hi! Classes are only RM190 a month." })]), send, brand.brandId, fa.id);
    expect(send.sent[0]!.text).toBe(firstContactFallback(0, "CIY.Club", "Lead 9"));
    expect(send.sent[0]!.text).not.toMatch(/RM/);
    const b = await newLead("60122000031");
    await runFollowup(db, null, send, brand.brandId, (await followup(b))!.id);
    expect(send.sent[1]!.text).toContain("Mika, CIY.Club's virtual assistant");
  });

  it("a send that fails is retried, then the team is told; the cron finds due steps", async () => {
    const lead = await newLead("60122000040");
    const f = (await followup(lead))!;
    expect((await dueFollowups(db)).some((d) => d.id === f.id)).toBe(true);
    const bad = fakeSend(true);
    for (let i = 0; i < 6; i++) { await makeDue(f.id); await runFollowup(db, null, bad, brand.brandId, f.id); }
    expect(await followup(lead)).toMatchObject({ status: "failed" });
    const notes = await withBrand(db, ctx(), (tx) => tx.query<{ data: { text: string } }>("SELECT data FROM lead_events WHERE lead_id = $1 AND kind = 'note'", [lead]));
    expect(notes.some((x) => x.data.text.includes("not on WhatsApp"))).toBe(true);
  });

  it("switching the pipeline off stops queued follow-ups at their next step", async () => {
    const lead = await newLead("60122000050");
    const f = (await followup(lead))!;
    await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, async (tx) => setFirstContact(tx, (await loadAccess(tx, brand.brandId, brand.ownerId, TODAY))!, "leads", false));
    expect(await runFollowup(db, null, fakeSend(), brand.brandId, f.id)).toMatchObject({ status: "stopped", reason: "pipeline off" });
  });
});
