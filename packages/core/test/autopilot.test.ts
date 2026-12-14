import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { makeDb, closeDbs } from "./db";
import {
  withBrand, createBrand, loadAccess, connectNumber, recordInbound, prepareSend, markSent, changePackage, runAutopilot, setAutopilot, setChatMika, setMikaChatLimit, looksAutomatic,
  type Database, type AiClient, type AiRequest, type AutopilotSend,
} from "../src";

let db: Database;
let masterId: string;
let brand: Awaited<ReturnType<typeof createBrand>>;
let acct: string;
const TODAY = new Date().toISOString().slice(0, 10);
afterAll(closeDbs);

function fakeAi(answers: string[]): AiClient & { asked: AiRequest[] } {
  const asked: AiRequest[] = [];
  return { model: "fake-model", asked, async complete(r) { asked.push(r); return { text: answers.shift() ?? "", model: "fake-model", inputTokens: 100, outputTokens: 20 }; } };
}
function fakeSend(): AutopilotSend & { sent: { to: string | null; text: string }[] } {
  const sent: { to: string | null; text: string }[] = [];
  const f = (async (p, text) => { sent.push({ to: p.to, text }); return `wamid.out${sent.length}${Date.now()}`; }) as AutopilotSend & { sent: typeof sent };
  f.sent = sent;
  return f;
}
const access = () => withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, async (tx) => (await loadAccess(tx, brand.brandId, brand.ownerId, TODAY))!);
let n = 0;
async function inbound(from: string, body: string) {
  const r = await withBrand(db, { brandId: brand.brandId }, (tx) => recordInbound(tx, brand.brandId, acct, { waMessageId: `wamid.ap${++n}`, from, profileName: "Aisyah Rahman", at: new Date(Date.now() + n), type: "text", body, payload: null }));
  return { brandId: brand.brandId, conversationId: r.conversationId, messageId: r.messageId };
}
const msgs = (conv: string) => withBrand(db, { brandId: brand.brandId }, (tx) => tx.query<{ direction: string; body: string; mika_draft: string | null; status: string }>(
  "SELECT direction, body, mika_draft, status FROM messages WHERE conversation_id = $1 ORDER BY created_at, id", [conv]));

beforeAll(async () => {
  db = await makeDb();
  brand = await createBrand(db, { owner: { email: "owner@ap.test", name: "AP Owner" }, brand: { name: "CIY.Club", slug: "ap-co", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
  masterId = crypto.randomUUID();
  await withBrand(db, { userId: masterId }, async (tx) => {
    await tx.query("SELECT set_config('app.platform', 'master', true)");
    await tx.query("INSERT INTO users (id, email, name, platform_role) VALUES ($1, 'admin@ap.test', 'Admin', 'master')", [masterId]);
  });
  await changePackage(db, masterId, brand.brandId, "business", "Autopilot tests");
  acct = await connectNumber(db, masterId, brand.brandId, { displayName: "Parents", phone: "+60 10-000 1111", phoneNumberId: "777000222", wabaId: "888000222" }, "Test number");
}, 120_000);

describe("Mika autopilot", () => {
  it("does nothing while autopilot is off", async () => {
    const ai = fakeAi([]), send = fakeSend();
    const r = await runAutopilot(db, ai, send, await inbound("60111000001", "Hi"));
    expect(r).toEqual({ status: "skipped", reason: "autopilot off" });
    expect(ai.asked).toHaveLength(0);
  });

  it("only number managers can switch it on; the switch is audited", async () => {
    const owner = await access();
    await expect(withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => setAutopilot(tx, { ...owner, isOwner: false, isSuperAdmin: false, grants: [] } as never, acct, true))).rejects.toThrow(/manage/);
    await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => setAutopilot(tx, owner, acct, true));
    const a = await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => tx.query<{ action: string }>("SELECT action FROM audit_log WHERE entity_id = $1 AND action LIKE 'autopilot%'", [acct]));
    expect(a.map((x) => x.action)).toEqual(["autopilot_on"]);
  });

  it("introduces herself as Mika the first time, answers, and is counted", async () => {
    const ai = fakeAi([JSON.stringify({ reply: "Hi Aisyah! I'm Mika, CIY.Club's virtual assistant. Classes are for ages 7 to 17. How old is your child?", handoff: false, reason: "" })]);
    const send = fakeSend();
    const m = await inbound("60111000002", "Hi, do you have coding classes?");
    const r = await runAutopilot(db, ai, send, m);
    expect(r.status).toBe("sent");
    expect(ai.asked[0]!.system).toContain(`introduce yourself exactly as "Mika, CIY.Club's virtual assistant"`);
    expect(send.sent[0]!.to).toBe("60111000002");
    const rows = await msgs(m.conversationId);
    expect(rows.at(-1)).toMatchObject({ direction: "out", mika_draft: "autopilot", status: "sent" });
    // Running again for the same message does nothing: it's no longer the latest.
    expect((await runAutopilot(db, fakeAi([]), send, m)).status).toBe("skipped");
    // Next turn: no second introduction.
    const ai2 = fakeAi([JSON.stringify({ reply: "Great, 9 is a perfect age to start.", handoff: false })]);
    await runAutopilot(db, ai2, send, await inbound("60111000002", "He is 9"));
    expect(ai2.asked[0]!.system).toContain("don't greet again");
    const usage = await withBrand(db, { brandId: brand.brandId }, (tx) => tx.query<{ n: number }>("SELECT count(*)::int AS n FROM ai_usage WHERE kind = 'autopilot'"));
    expect(usage[0]!.n).toBe(2);
  });

  it("never sends money or grants: a neutral line goes instead and the chat is handed over", async () => {
    const ai = fakeAi([JSON.stringify({ reply: "The fee is RM 250 a month.", handoff: false })]);
    const send = fakeSend();
    const m = await inbound("60111000003", "how much is it?");
    const r = await runAutopilot(db, ai, send, m);
    expect(r).toMatchObject({ status: "sent", handoff: true });
    expect(send.sent[0]!.text).toBe("Thank you! A member of our team will get back to you shortly.");
    expect(send.sent[0]!.text).not.toMatch(/RM/);
    // Handed over: Mika stays out until a person has written.
    const ai2 = fakeAi(["{}"]);
    expect(await runAutopilot(db, ai2, send, await inbound("60111000003", "hello?"))).toEqual({ status: "skipped", reason: "handed over to the team" });
    expect(ai2.asked).toHaveLength(0);
    const note = await withBrand(db, { brandId: brand.brandId }, (tx) => tx.query<{ data: { text: string } }>(
      "SELECT e.data FROM lead_events e JOIN conversations c ON c.lead_id = e.lead_id WHERE c.id = $1 AND e.kind = 'note'", [m.conversationId]));
    expect(note[0]!.data.text).toMatch(/handed this chat to the team/);
  });

  it("per chat: stop wins over the number; attend works with the number off and resumes straight away when asked", async () => {
    const owner = await access();
    const ok = JSON.stringify({ reply: "Sure, happy to help.", handoff: false });
    // Stop for this lead, though the number's autopilot is on.
    const m1 = await inbound("60111000006", "Hi");
    await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => setChatMika(tx, owner, ["MY"], m1.conversationId, "off"));
    expect(await runAutopilot(db, fakeAi([ok]), fakeSend(), await inbound("60111000006", "Hello?"))).toEqual({ status: "skipped", reason: "stopped for this lead" });

    // Number off, chat forced on with 0 hours: Mika answers even right after the team wrote.
    await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => setAutopilot(tx, owner, acct, false));
    const m2 = await inbound("60111000007", "Hi");
    await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, async (tx) => {
      const p = await prepareSend(tx, owner, ["MY"], m2.conversationId, { kind: "text", body: "Hi from the team" });
      await markSent(tx, brand.brandId, p.messageId, "wamid.human7");
    });
    expect((await runAutopilot(db, fakeAi([ok]), fakeSend(), await inbound("60111000007", "thanks"))).status).toBe("skipped"); // number off, no chat switch
    await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => setChatMika(tx, owner, ["MY"], m2.conversationId, "on", 0));
    expect((await runAutopilot(db, fakeAi([ok]), fakeSend(), await inbound("60111000007", "what ages?"))).status).toBe("sent");

    // Forced on with the default 3 hours: waits after the team writes.
    await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => setChatMika(tx, owner, ["MY"], m2.conversationId, "on", 3));
    await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, async (tx) => {
      const p = await prepareSend(tx, owner, ["MY"], m2.conversationId, { kind: "text", body: "Team again" });
      await markSent(tx, brand.brandId, p.messageId, "wamid.human8");
    });
    expect(await runAutopilot(db, fakeAi([ok]), fakeSend(), await inbound("60111000007", "ok"))).toEqual({ status: "skipped", reason: "team active in this chat" });
    await expect(withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => setChatMika(tx, owner, ["MY"], m2.conversationId, "on", 99))).rejects.toThrow(/72 hours/);
    const a = await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => tx.query<{ n: number }>("SELECT count(*)::int AS n FROM audit_log WHERE entity = 'conversation' AND action = 'mika_mode'"));
    expect(a[0]!.n).toBe(3);
    await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => setAutopilot(tx, owner, acct, true));
  });

  it("after 8 replies in a day she hands over; choosing Attend starts the count again", async () => {
    const owner = await access();
    const ok = () => JSON.stringify({ reply: "Sure!", handoff: false });
    let last;
    for (let i = 0; i < 8; i++) expect((await runAutopilot(db, fakeAi([ok()]), fakeSend(), await inbound("60111000009", `q${i}`))).status).toBe("sent");
    last = await inbound("60111000009", "one more");
    expect(await runAutopilot(db, fakeAi([ok()]), fakeSend(), last)).toMatchObject({ status: "sent", handoff: true });
    await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => setChatMika(tx, owner, ["MY"], last.conversationId, "on", 0));
    const s = fakeSend();
    expect(await runAutopilot(db, fakeAi([ok()]), s, await inbound("60111000009", "and again"))).toMatchObject({ status: "sent", handoff: false });
    expect(s.sent[0]!.text).toBe("Sure!");
  });

  it("no daily limit when the brand chooses so, but the hourly loop guard stays", async () => {
    const owner = await access();
    await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => setMikaChatLimit(tx, owner, null));
    const ok = () => JSON.stringify({ reply: "Sure!", handoff: false });
    for (let i = 0; i < 20; i++) expect(await runAutopilot(db, fakeAi([ok()]), fakeSend(), await inbound("60111000010", `q${i}`))).toMatchObject({ status: "sent", handoff: false });
    expect(await runAutopilot(db, fakeAi([ok()]), fakeSend(), await inbound("60111000010", "again"))).toMatchObject({ status: "sent", handoff: true });
    await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => setMikaChatLimit(tx, owner, 8));
  }, 60_000);

  it("recognises auto-responders", () => {
    expect(looksAutomatic("Thank you for contacting ABC Tuition! We will get back to you shortly.", [])).toBe(true);
    expect(looksAutomatic("Terima kasih kerana menghubungi kami. Kami akan membalas secepat mungkin.", [])).toBe(true);
    expect(looksAutomatic("Reply with 1 for fees, 2 for location", [])).toBe(true);
    expect(looksAutomatic("My son is 9, do you have Saturday classes?", [])).toBe(false);
    expect(looksAutomatic("ok", ["ok"])).toBe(false);  // short repeats are normal
    expect(looksAutomatic("Hello, our team is busy right now please wait", ["Hello, our team is busy right now please wait"])).toBe(true);
  });

  it("on the third automatic reply from the lead's side, Mika hands over without replying", async () => {
    const away = "Thank you for contacting Bright Kids Centre. We will get back to you shortly.";
    const ok = JSON.stringify({ reply: "No problem, I'll wait for you to get back to us.", handoff: false, auto_reply: true });
    const s1 = fakeSend();
    expect((await runAutopilot(db, fakeAi([ok]), s1, await inbound("60111000011", away))).status).toBe("sent");
    expect((await runAutopilot(db, fakeAi([ok]), s1, await inbound("60111000011", away))).status).toBe("sent");
    const ai3 = fakeAi([ok]);
    const m3 = await inbound("60111000011", away);
    expect(await runAutopilot(db, ai3, s1, m3)).toMatchObject({ status: "skipped", reason: "auto-responder: handed over" });
    expect(ai3.asked).toHaveLength(0);          // known pattern: no AI call needed
    expect(s1.sent).toHaveLength(2);            // nothing sent the third time
    const c = await withBrand(db, { brandId: brand.brandId }, (tx) => tx.query<{ mika_handoff_at: string | null; mika_auto_replies: number }>(
      "SELECT mika_handoff_at, mika_auto_replies FROM conversations WHERE id = $1", [m3.conversationId]));
    expect(c[0]!.mika_handoff_at).not.toBeNull();
    expect(c[0]!.mika_auto_replies).toBe(3);
    // The hand-over is in the queue.
    const q = await withBrand(db, { brandId: brand.brandId }, (tx) => tx.query<{ kind: string; status: string }>("SELECT kind, status FROM handoffs h JOIN conversations c ON c.lead_id = h.lead_id WHERE c.id = $1", [m3.conversationId]));
    expect(q).toEqual([{ kind: "mika", status: "waiting" }]);
    // Handed over: further auto-replies are ignored.
    expect(await runAutopilot(db, fakeAi([ok]), s1, await inbound("60111000011", away))).toEqual({ status: "skipped", reason: "handed over to the team" });
  });

  it("Mika's own judgement counts too (an auto-reply the patterns don't know)", async () => {
    const odd = () => JSON.stringify({ reply: "Noted, we'll wait.", handoff: false, auto_reply: true });
    const s = fakeSend();
    await runAutopilot(db, fakeAi([odd()]), s, await inbound("60111000012", "Hi there! Kak Ani sedang bercuti 🌴"));
    await runAutopilot(db, fakeAi([odd()]), s, await inbound("60111000012", "Hi there! Kak Ani sedang bercuti 🌴 sampai Isnin"));
    expect(await runAutopilot(db, fakeAi([odd()]), s, await inbound("60111000012", "Kak Ani on leave, back Monday"))).toMatchObject({ status: "skipped", reason: "auto-responder: handed over" });
    expect(s.sent).toHaveLength(2);
  });

  it("stays out while a person from the team is active in the chat", async () => {
    const m = await inbound("60111000004", "Hi");
    const owner = await access();
    await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, async (tx) => {
      const p = await prepareSend(tx, owner, ["MY"], m.conversationId, { kind: "text", body: "Hi! This is the team." });
      await markSent(tx, brand.brandId, p.messageId, "wamid.human1");
    });
    const ai = fakeAi(["{}"]);
    expect(await runAutopilot(db, ai, fakeSend(), await inbound("60111000004", "ok thanks"))).toEqual({ status: "skipped", reason: "team active in this chat" });
  });

  it("Mika's own handoff choice (asks for a person) is respected", async () => {
    const ai = fakeAi([JSON.stringify({ reply: "Sure, a member of our team will call you shortly.", handoff: true, reason: "asked for a call" })]);
    const m = await inbound("60111000005", "can someone call me?");
    expect(await runAutopilot(db, ai, fakeSend(), m)).toMatchObject({ status: "sent", handoff: true });
    const c = await withBrand(db, { brandId: brand.brandId }, (tx) => tx.query<{ mika_handoff_reason: string }>("SELECT mika_handoff_reason FROM conversations WHERE id = $1", [m.conversationId]));
    expect(c[0]!.mika_handoff_reason).toBe("asked for a call");
  });
});
