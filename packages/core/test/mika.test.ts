import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { makeDb, closeDbs } from "./db";
import {
  withBrand, createBrand, loadAccess, connectNumber, recordInbound, prepareSend, listConversations, invite, acceptInvitation, changePackage,
  setLeadField, moneyOrGrant, mikaDraft, refreshLeadInsight, getLeadInsight, saveMikaInstructions, getMikaInstructions, askMikaInsights,
  buildBrief, runMorningBriefs, cleanPlan, MikaUnavailable, anthropicClient,
  type Database, type AiClient, type AiRequest, type BriefDelivery,
} from "../src";

let db: Database;
let masterId: string;
let brand: Awaited<ReturnType<typeof createBrand>>;
let acct: string;
let leadId: string;
let convId: string;
let sara: string;
let cory: string;
const TODAY = new Date().toISOString().slice(0, 10);
afterAll(closeDbs);

/** A stand-in for the AI model: answers from a queue and keeps what it was asked. */
function fakeAi(answers: string[]): AiClient & { asked: AiRequest[] } {
  const asked: AiRequest[] = [];
  return {
    model: "fake-model", asked,
    async complete(r) { asked.push(r); return { text: answers.shift() ?? "", model: "fake-model", inputTokens: 100, outputTokens: 20 }; },
  };
}

const who = () => ({ brandId: brand.brandId, userId: brand.ownerId });
const asOwner = <T,>(fn: Parameters<typeof withBrand<T>>[2]) => withBrand(db, who(), fn);
const access = (userId = brand.ownerId) => withBrand(db, { brandId: brand.brandId, userId }, async (tx) => (await loadAccess(tx, brand.brandId, userId, TODAY))!);
const inbound = (id: string, from: string, body: string, name = "Aisyah") =>
  withBrand(db, { brandId: brand.brandId }, (tx) => recordInbound(tx, brand.brandId, acct, { waMessageId: id, from, profileName: name, at: new Date(), type: "text", body, payload: { id } }));

beforeAll(async () => {
  db = await makeDb();
  brand = await createBrand(db, { owner: { email: "owner@mika.test", name: "Linggam Rammoo" }, brand: { name: "Mika Co", slug: "mika-co", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
  masterId = crypto.randomUUID();
  await withBrand(db, { userId: masterId }, async (tx) => {
    await tx.query("SELECT set_config('app.platform', 'master', true)");
    await tx.query("INSERT INTO users (id, email, name, platform_role) VALUES ($1, 'admin@mika.test', 'Admin', 'master')", [masterId]);
  });
  acct = await connectNumber(db, masterId, brand.brandId, { displayName: "Test", phone: "+1 555 000 1111", phoneNumberId: "777000111", wabaId: "888000111" }, "Test number");
  leadId = (await inbound("wamid.m1", "60123456789", "Hi, do you have coding classes for my son? He is 9")).leadId!;
  const oa = await access();
  convId = (await asOwner((tx) => listConversations(tx, oa, ["MY"])))[0]!.id;
  // A sensitive (price) field on the lead: Mika must never see it.
  await asOwner(async (tx) => {
    const p = (await tx.query<{ pipeline_id: string }>("SELECT pipeline_id FROM leads WHERE id = $1", [leadId]))[0]!;
    await tx.query("INSERT INTO pipeline_fields (brand_id, pipeline_id, key, label, type, sensitive, position) VALUES ($1, $2, 'quoted_fee', 'Quoted fee', 'money', true, 99)", [brand.brandId, p.pipeline_id]);
    await setLeadField(tx, brand.brandId, leadId, "quoted_fee", "RM 4,800", { type: "user", id: brand.ownerId });
  });
  // Sara, Sales: sees every lead in her pipeline (brand-wide here, so all MY leads).
  const { token } = await asOwner(async (tx) => invite(tx, brand.brandId, { fullName: "Sara Sales", email: "sara@mika.test", mobile: "0123000001", mobileCallingCode: "60", roles: [{ role: "sales", scopeType: "brand" }] }, (await loadAccess(tx, brand.brandId, brand.ownerId, TODAY))!));
  sara = crypto.randomUUID();
  await withBrand(db, { userId: sara }, (tx) => tx.query("INSERT INTO users (id, email, name) VALUES ($1, 'sara@mika.test', 'Sara')", [sara]));
  await withBrand(db, { brandId: brand.brandId, userId: sara }, (tx) => acceptInvitation(tx, token, { id: sara, email: "sara@mika.test" }, { fullName: "Sara Sales", mobile: "0123000001", mobileCallingCode: "60" }));
  // Cory, a Viewer: sees no leads at all.
  const c = await asOwner(async (tx) => invite(tx, brand.brandId, { fullName: "Cory Coach", email: "cory@mika.test", mobile: "0123000002", mobileCallingCode: "60", roles: [{ role: "viewer", scopeType: "brand" }] }, (await loadAccess(tx, brand.brandId, brand.ownerId, TODAY))!));
  cory = crypto.randomUUID();
  await withBrand(db, { userId: cory }, (tx) => tx.query("INSERT INTO users (id, email, name) VALUES ($1, 'cory@mika.test', 'Cory')", [cory]));
  await withBrand(db, { brandId: brand.brandId, userId: cory }, (tx) => acceptInvitation(tx, c.token, { id: cory, email: "cory@mika.test" }, { fullName: "Cory Coach", mobile: "0123000002", mobileCallingCode: "60" }));
}, 120_000);

describe("the money and grant guard", () => {
  it("holds back amounts of money and grants, and lets ordinary numbers through", () => {
    for (const t of ["It's RM 1,200 a month", "Only RM1200", "MYR 500 per term", "USD99", "S$ 300", "about 1,500 ringgit", "2.5k ringgit", "20% off this week", "Rp 500.000", "฿900"]) expect(moneyOrGrant(t), t).toBe("money");
    for (const t of ["You may qualify for a government grant", "HRD Corp claimable", "Ada geran untuk ini"]) expect(moneyOrGrant(t), t).toBe("grant");
    for (const t of ["Thanks 5 kids are in class", "Class is at 10am on Saturday", "Level 2, age 9", "Our team will share the fees with you on a call", "Call us at +60 12-345 6789", "We were granted access"]) expect(moneyOrGrant(t), t).toBeNull();
  });
});

describe("Mika's instructions", () => {
  it("only people with mika.manage (owners have it) may change them; changes are audited", async () => {
    const oa = await access();
    await asOwner((tx) => saveMikaInstructions(tx, oa, null, "We teach coding to kids aged 6 to 17.", { type: "user", id: brand.ownerId }));
    const sa = await access(sara);
    await expect(withBrand(db, { brandId: brand.brandId, userId: sara }, (tx) => saveMikaInstructions(tx, sa, null, "hacked", { type: "user", id: sara }))).rejects.toThrow(MikaUnavailable);
    const ins = await asOwner((tx) => getMikaInstructions(tx, brand.brandId));
    expect(ins.brand).toBe("We teach coding to kids aged 6 to 17.");
    const log = await asOwner((tx) => tx.query("SELECT 1 FROM audit_log WHERE entity = 'mika_instructions'"));
    expect(log.length).toBe(1);
  });
});

describe("reply drafts", () => {
  it("drafts from the chat and instructions, never shows Mika a price field, and counts the call", async () => {
    const ai = fakeAi(["Hi Aisyah! This is Linggam from Mika Co. Yes, we have coding classes for 9-year-olds. Would Saturday morning suit you for a free trial?"]);
    const r = await mikaDraft(db, who(), await access(), ["MY"], convId, ai);
    expect(r).toMatchObject({ ok: true });
    const sys = ai.asked[0]!.system;
    const user = ai.asked[0]!.messages[0]!.content;
    expect(sys).toContain("We teach coding to kids aged 6 to 17.");
    expect(sys).toContain("this is Linggam from Mika Co");          // first contact: introduce
    expect(user).toContain("do you have coding classes for my son");
    expect(sys + user).not.toContain("4,800");
    expect(sys + user).not.toContain("Quoted fee");
    const used = await asOwner((tx) => tx.query<{ kind: string; held_back: boolean }>("SELECT kind, held_back FROM ai_usage"));
    expect(used).toEqual([{ kind: "draft", held_back: false }]);
  });

  it("a draft that names a price is held back (and recorded as held back)", async () => {
    const r = await mikaDraft(db, who(), await access(), ["MY"], convId, fakeAi(["Sure, it's only RM 350 a month!"]));
    expect(r).toMatchObject({ ok: false, reason: "held_back" });
    const held = await asOwner((tx) => tx.query("SELECT 1 FROM ai_usage WHERE held_back"));
    expect(held.length).toBe(1);
  });

  it("someone who can't see the conversation gets nothing; a sent draft is marked", async () => {
    const r = await mikaDraft(db, { brandId: brand.brandId, userId: cory }, await access(cory), ["MY"], convId, fakeAi(["x"]));
    expect(r).toMatchObject({ ok: false, reason: "not_found" });
    const a = await access();
    const p = await asOwner((tx) => prepareSend(tx, a, ["MY"], convId, { kind: "text", body: "Hi Aisyah! Saturday trial?", mikaDraft: "edited" }));
    const m = await asOwner((tx) => tx.query<{ mika_draft: string }>("SELECT mika_draft FROM messages WHERE id = $1", [p.messageId]));
    expect(m[0]!.mika_draft).toBe("edited");
  });
});

describe("summary, next step and score", () => {
  it("is stored on the lead and audited; new messages since are counted", async () => {
    const ai = fakeAi([`Here you go: {"summary": "Parent of a 9-year-old asking about coding classes.", "next_step": "Book a free trial for Saturday", "score": "hot", "score_reason": "Asked directly about classes."}`]);
    const r = await refreshLeadInsight(db, who(), await access(), ["MY"], leadId, ai);
    expect(r).toMatchObject({ ok: true, insight: { score: "hot", next_step: "Book a free trial for Saturday" } });
    expect(ai.asked[0]!.messages[0]!.content).not.toContain("4,800");
    await inbound("wamid.m2", "60123456789", "Saturday is good");
    const i = await asOwner((tx) => getLeadInsight(tx, brand.brandId, leadId));
    expect(i).toMatchObject({ score: "hot", new_messages: 1 });
    const log = await asOwner((tx) => tx.query<{ actor_type: string }>("SELECT actor_type FROM audit_log WHERE action = 'mika_insight'"));
    expect(log).toEqual([{ actor_type: "ai" }]);
  });
});

describe("the morning brief", () => {
  it("lists chats waiting and hot leads; the 8:30 run sends once a day", async () => {
    const oa = await access();
    const b = await asOwner((tx) => buildBrief(tx, oa, ["MY"]));
    expect(b.empty).toBe(false);
    expect(b.chats.items[0]).toMatchObject({ leadId, conversationId: convId });
    expect(b.hot.items[0]).toMatchObject({ leadId, detail: "Book a free trial for Saturday" });
    // 8:40 in Kuala Lumpur = 00:40 UTC.
    const at = new Date(`${TODAY}T00:40:00Z`);
    const sent: BriefDelivery[] = [];
    const first = await runMorningBriefs(db, at, async (d) => { sent.push(d); });
    expect(first.sent).toBeGreaterThanOrEqual(1);
    expect(sent.find((s) => s.email === "owner@mika.test")?.brief.hot.count).toBe(1);
    const again = await runMorningBriefs(db, at, async (d) => { sent.push(d); });
    expect(again.due).toBe(0);
    // Outside 8:xx nobody is due.
    expect((await runMorningBriefs(db, new Date(`${TODAY}T05:00:00Z`), async () => {})).due).toBe(0);
  });
});

describe("Mika Insights", () => {
  it("needs the Business package; answers with the app's own counts, limited to what each person sees", async () => {
    const ask = (u: string, ai: AiClient) => access(u).then((a) => askMikaInsights(db, { brandId: brand.brandId, userId: u }, a, ["MY"], "How many leads by source this month?", ai));
    expect(await ask(brand.ownerId, fakeAi([]))).toMatchObject({ ok: false, message: expect.stringMatching(/Business package/) });
    await changePackage(db, masterId, brand.brandId, "business", "Testing Mika Insights");
    const plan = `{"metric": "new_leads", "group_by": "source", "period": "this_month", "pipeline": null, "country": null, "source": null, "title": "Leads by source"}`;
    const r = await ask(brand.ownerId, fakeAi([plan, "The 1 lead this month came from WhatsApp."]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.result.total).toBe(1);
    expect(r.result.answer).toContain("1 lead");
    expect(r.result.chart).toBe("bar");
    // Sara (Sales) sees every lead in her pipeline, so she counts it too, though she owns none.
    const s = await ask(sara, fakeAi([plan, "1 lead."]));
    expect(s.ok && s.result.total).toBe(1);
    // Off-menu questions are turned down politely.
    expect(await ask(brand.ownerId, fakeAi([`{"unsupported": "I can count leads by source, stage, owner or month."}`]))).toMatchObject({ ok: false, message: expect.stringMatching(/count leads/) });
  });

  it("an unknown plan falls back to safe choices", () => {
    expect(cleanPlan({ metric: "DROP TABLE leads", group_by: "owner", period: "forever", pipeline: "nope", country: "my" }, { pipelines: ["leads"], countries: ["MY"], sources: [] }))
      .toMatchObject({ metric: "new_leads", group_by: "owner", period: "30d", pipeline: null, country: "MY" });
  });
});

describe("package allowance", () => {
  it("stops drafts when the month's AI allowance is used up", async () => {
    await changePackage(db, masterId, brand.brandId, "starter", "Back to Starter");
    await asOwner(async (tx) => {
      for (let i = 0; i < 50; i++) await tx.query("INSERT INTO ai_usage (brand_id, kind) VALUES ($1, 'summary')", [brand.brandId]);
    });
    const r = await mikaDraft(db, who(), await access(), ["MY"], convId, fakeAi(["Hello"]));
    expect(r).toMatchObject({ ok: false, reason: "unavailable", message: expect.stringMatching(/50 AI replies/) });
    await expect(asOwner((tx) => tx.query("DELETE FROM ai_usage"))).rejects.toThrow();
  });
});

describe("the Anthropic client", () => {
  it("sends the key in a header and reads text and usage; retries once when busy", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    let n = 0;
    const fetchFake = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (n++ === 0) return new Response("overloaded", { status: 529 });
      return new Response(JSON.stringify({ model: "claude-x", content: [{ type: "text", text: "Hello" }], usage: { input_tokens: 12, output_tokens: 3 } }), { status: 200 });
    }) as unknown as typeof fetch;
    const c = anthropicClient({ apiKey: "test-key", baseUrl: "https://gw.example/anthropic/", fetch: fetchFake });
    const r = await c.complete({ system: "s", messages: [{ role: "user", content: "hi" }] });
    expect(r).toEqual({ text: "Hello", model: "claude-x", inputTokens: 12, outputTokens: 3 });
    expect(calls).toHaveLength(2);
    expect(calls[0]!.url).toBe("https://gw.example/anthropic/v1/messages");
    expect((calls[0]!.init.headers as Record<string, string>)["x-api-key"]).toBe("test-key");
  });
});
