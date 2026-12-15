import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { makeDb, closeDbs } from "./db";
import {
  withBrand, withPlatform, createBrand, loadAccess, invite, acceptInvitation, saveBranch, connectNumber, recordInbound, prepareSend, markSent, moveStage,
  handToBranch, takeHandoff, leagueTable, copyTheWinner, latestLeagueInsight, handedOverLeads, protectionWarnings, ownershipHistory, contactDetails, LeagueError,
  type Database, type AccessContext, type Tx, type AiClient,
} from "../src";

let db: Database;
let b: Awaited<ReturnType<typeof createBrand>>;
const TODAY = new Date().toISOString().slice(0, 10);
let acct: string, usj: string, setia: string;
let usjMgr: { userId: string; membershipId: string }, setiaMgr: { userId: string; membershipId: string };
afterAll(closeDbs);

const as = <T,>(userId: string, fn: (tx: Tx, a: AccessContext) => Promise<T>) =>
  withBrand(db, { brandId: b.brandId, userId }, async (tx) => fn(tx, (await loadAccess(tx, b.brandId, userId, TODAY))!));
const owner = <T,>(fn: (tx: Tx, a: AccessContext) => Promise<T>) => as(b.ownerId, fn);

async function join(email: string, unit: string) {
  const { token } = await owner((tx, a) => invite(tx, b.brandId, { fullName: email, email, mobile: "012-345 0000", mobileCallingCode: "+60", roles: [{ role: "branch_manager", scopeType: "unit", scopeId: unit }] }, a));
  const id = crypto.randomUUID();
  await withBrand(db, { userId: id }, (tx) => tx.query("INSERT INTO users (id, email, name) VALUES ($1, $2, $2)", [id, email]));
  const r = await withBrand(db, { brandId: b.brandId, userId: id }, (tx) => acceptInvitation(tx, token, { id, email }, { fullName: email, mobile: "0123450000", mobileCallingCode: "60" }));
  return { userId: id, membershipId: r.membershipId };
}
let n = 0;
async function leadAt(unit: string) {
  const r = await withBrand(db, { brandId: b.brandId }, (tx) => recordInbound(tx, b.brandId, acct, { waMessageId: `wamid.lg${++n}`, from: `6011100${String(1000 + n)}`, profileName: `Parent ${n}`, at: new Date(), type: "text", body: "Hi, classes?", payload: null }));
  await owner((tx, a) => handToBranch(tx, a, ["MY"], r.leadId!, unit, ""));
  return { leadId: r.leadId!, conversationId: r.conversationId };
}
async function reply(who: { userId: string }, conversationId: string, body: string) {
  await as(who.userId, async (tx, a) => {
    const p = await prepareSend(tx, a, ["MY"], conversationId, { kind: "text", body });
    await markSent(tx, b.brandId, p.messageId, `wamid.r${++n}`);
  });
}

beforeAll(async () => {
  db = await makeDb();
  b = await createBrand(db, { owner: { email: "owner@lg.test", name: "LG Owner" }, brand: { name: "LG Co", slug: "lg-co", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
  const masterId = crypto.randomUUID();
  await withBrand(db, { userId: masterId }, async (tx) => {
    await tx.query("SELECT set_config('app.platform', 'master', true)");
    await tx.query("INSERT INTO users (id, email, name, platform_role) VALUES ($1, 'admin@lg.test', 'Admin', 'master')", [masterId]);
  });
  await withPlatform(db, { masterId, brandId: b.brandId, mode: "write", reason: "tests" }, (tx) => tx.query("UPDATE brands SET package_id = 'global' WHERE id = $1", [b.brandId]));
  acct = await connectNumber(db, masterId, b.brandId, { displayName: "Parents", phone: "+60 10-000 3333", phoneNumberId: "777000333", wabaId: "888000333" }, "Test number");
  await owner(async (tx, a) => {
    usj = await saveBranch(tx, b.brandId, { name: "USJ", type: "partner", status: "open", countryCode: "MY", town: "Subang Jaya", state: "Selangor" }, a);
    setia = await saveBranch(tx, b.brandId, { name: "Setia Alam", type: "partner", status: "open", countryCode: "MY", town: "Shah Alam", state: "Selangor" }, a);
  });
  usjMgr = await join("usj@lg.test", usj);
  setiaMgr = await join("setia@lg.test", setia);

  // USJ: replies fast and wins; Setia: one lead not followed up for over a day, one closed with no reply.
  const a1 = await leadAt(usj);
  await reply(usjMgr, a1.conversationId, "Hi! Happy to help. How old is your child?");
  await withBrand(db, { brandId: b.brandId }, (tx) => moveStage(tx, b.brandId, a1.leadId, "won", { type: "user", id: usjMgr.userId }));
  const s1 = await leadAt(setia);
  await withBrand(db, { brandId: b.brandId }, (tx) => tx.query("UPDATE handoffs SET created_at = now() - interval '2 days', due_at = now() - interval '2 days' WHERE lead_id = $1", [s1.leadId]));
  const s2 = await leadAt(setia);
  await withBrand(db, { brandId: b.brandId }, (tx) => moveStage(tx, b.brandId, s2.leadId, "lost", { type: "user", id: setiaMgr.userId }));
  // Setia sends a personal number in another chat.
  const s3 = await leadAt(setia);
  await reply(setiaMgr, s3.conversationId, "WhatsApp me directly at 012-998 7766 for a better deal");
}, 180_000);

describe("Branch league", () => {
  it("ranks branches; only people with team reports can see it", async () => {
    const t = await owner((tx, a) => leagueTable(tx, a, ["MY"], "MY", 30));
    const u = t.find((r) => r.name === "USJ")!;
    const s = t.find((r) => r.name === "Setia Alam")!;
    expect(u.rank).toBe(1);
    expect(u.replied).toBe(1);
    expect(u.conversion_pct).toBe(100);
    expect(s.conversion_pct).toBe(0);
    expect(s.leads).toBe(3);
    await expect(as(usjMgr.userId, (tx, a) => leagueTable(tx, a, ["MY"], "MY", 30))).rejects.toThrow(LeagueError);
  });

  it("copy the winner: drops any money in the AI's text, stores the result", async () => {
    const ai: AiClient & { asked: string[] } = { model: "fake", asked: [], async complete(r) {
      this.asked.push(r.messages[0]!.content);
      return { model: "fake", inputTokens: 10, outputTokens: 10, text: JSON.stringify({
        differences: ["USJ replies within minutes and asks the child's age first"],
        replies: [{ situation: "first message", text: "Hi! How old is your child?" }, { situation: "price", text: "It's RM 250 a month" }],
        coaching: [{ branch: "Setia Alam", tips: ["Reply within 15 minutes", "Keep the chat in the CRM"] }] }) };
    } };
    const acc = await owner(async (_tx, a) => a);
    const r = await copyTheWinner(db, acc, ["MY"], ai, "MY", 30);
    expect(r.top).toEqual(["USJ"]);
    expect(r.replies.map((x) => x.text)).toEqual(["Hi! How old is your child?"]);
    expect(ai.asked[0]).toContain("Happy to help");                 // USJ's chat was read
    expect((await owner((tx, a) => latestLeagueInsight(tx, a, ["MY"], "MY")))!.coaching[0]!.branch).toBe("Setia Alam");
  });
});

describe("Sales at every level can write to their leads", () => {
  it("brand-wide, country, pipeline and branch sales can send", async () => {
    const pipelineId = (await withBrand(db, { brandId: b.brandId }, (tx) => tx.query<{ id: string }>("SELECT pipeline_id AS id FROM channel_accounts a JOIN lead_sources s ON s.id = a.source_id WHERE a.id = $1", [acct])))[0]!.id;
    const scopes: [string, string | undefined][] = [["brand", undefined], ["country", "MY"], ["pipeline", pipelineId], ["unit", usj]];
    for (const [scopeType, scopeId] of scopes) {
      const email = `sales-${scopeType}@lg.test`;
      const { token } = await owner((tx, a) => invite(tx, b.brandId, { fullName: email, email, mobile: "012-345 0000", mobileCallingCode: "+60", roles: [{ role: "sales", scopeType: scopeType as "brand", scopeId }] }, a));
      const id = crypto.randomUUID();
      await withBrand(db, { userId: id }, (tx) => tx.query("INSERT INTO users (id, email, name) VALUES ($1, $2, $2)", [id, email]));
      const m = await withBrand(db, { brandId: b.brandId, userId: id }, (tx) => acceptInvitation(tx, token, { id, email }, { fullName: email, mobile: "0123450000", mobileCallingCode: "60" }));
      const l = await leadAt(usj);
      await withBrand(db, { brandId: b.brandId }, (tx) => tx.query("UPDATE leads SET owner_membership_id = $2 WHERE id = $1", [l.leadId, m.membershipId]));
      await reply({ userId: id }, l.conversationId, `Hello from ${scopeType} sales`);
      // They also see leads in their scope that aren't theirs.
      const other = await leadAt(usj);
      const seen = await as(id, (tx, a) => tx.query("SELECT 1 FROM leads l WHERE l.id = $1", [other.leadId]).then(async () => {
        const { leadScope } = await import("../src/leadQueries");
        const sc = leadScope(a, ["MY"], 2);
        return (await tx.query(`SELECT 1 FROM leads l WHERE l.id = $1 AND ${sc.sql}`, [other.leadId, ...sc.params])).length;
      }));
      expect([scopeType, seen]).toEqual([scopeType, 1]);
    }
  });
});

describe("Lead protection", () => {
  it("shows which handed-over leads were followed up", async () => {
    const h = await owner((tx, a) => handedOverLeads(tx, a, ["MY"], "MY", 30));
    expect(h.filter((x) => x.branch === "Setia Alam" && x.state === "not_followed")).toHaveLength(1);
    expect(h.some((x) => x.branch === "USJ" && x.state === "followed")).toBe(true);
  });

  it("warns about contact details sent and leads closed without a reply", async () => {
    const w = await owner((tx, a) => protectionWarnings(tx, a, ["MY"], "MY", 30));
    expect(w.some((x) => x.kind === "contact_shared" && x.branch === "Setia Alam" && /phone number/.test(x.detail))).toBe(true);
    expect(w.some((x) => x.kind === "closed_without_reply" && x.branch === "Setia Alam")).toBe(true);
    expect(w.some((x) => x.branch === "USJ")).toBe(false);
  });

  it("recognises contact details but not the brand's own number", () => {
    expect(contactDetails("call me 012-998 7766", [])).toBe("a phone number");
    expect(contactDetails("our line is +60 10-000 3333", ["60100003333"])).toBeNull();
    expect(contactDetails("chat here wa.me/60123", [])).toBe("a WhatsApp link");
    expect(contactDetails("email me at ali@gmail.com", [])).toBe("an email address");
    expect(contactDetails("Saturday 10am works", [])).toBeNull();
  });

  it("keeps who owned the lead and where, and the history can't be changed", async () => {
    const t = await owner((tx, a) => leagueTable(tx, a, ["MY"], "MY", 30));
    expect(t.length).toBeGreaterThan(0);
    const lead = (await withBrand(db, { brandId: b.brandId }, (tx) => tx.query<{ lead_id: string }>(
      "SELECT lead_id FROM handoffs WHERE unit_id = $1 LIMIT 1", [usj])))[0]!.lead_id;
    await as(usjMgr.userId, async (tx, a) => {
      const h = (await tx.query<{ id: string }>("SELECT id FROM handoffs WHERE lead_id = $1 AND status IN ('waiting','taken')", [lead]))[0];
      if (h) await takeHandoff(tx, a, ["MY"], h.id).catch(() => undefined);
    });
    const hist = await withBrand(db, { brandId: b.brandId }, (tx) => ownershipHistory(tx, b.brandId, lead));
    expect(hist[0]!.branch).toBe("USJ");
    expect(hist.length).toBeGreaterThanOrEqual(2);
    await expect(withBrand(db, { brandId: b.brandId }, (tx) => tx.query("DELETE FROM lead_ownership WHERE lead_id = $1", [lead]))).rejects.toThrow(/can't be changed/);
  });
});
