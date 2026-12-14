import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { makeDb, closeDbs } from "./db";
import {
  withBrand, withPlatform, createBrand, loadAccess, invite, acceptInvitation, saveBranch, addSource, intakeLead,
  openMikaHandoff, handToBranch, takeHandoff, closeHandoff, expireHandoff, dueHandoffs, listHandoffs, waitingHandoffCount, branchChoices,
  handoffRecipients, saveHandoffSettings, getHandoffSettings, giveChoices, giveLead, HandoffError,
  type Database, type AccessContext, type Tx,
} from "../src";

let db: Database;
let b: Awaited<ReturnType<typeof createBrand>>;
const TODAY = new Date().toISOString().slice(0, 10);
let pipelineId: string, sourceId: string;
let usj: string, setia: string, kk: string;
let siva: { user: { id: string }; membershipId: string };
let usjMgr: { user: { id: string }; membershipId: string };
let setiaMgr: { user: { id: string }; membershipId: string };
afterAll(closeDbs);

const as = <T,>(userId: string, fn: (tx: Tx, a: AccessContext) => Promise<T>) =>
  withBrand(db, { brandId: b.brandId, userId }, async (tx) => fn(tx, (await loadAccess(tx, b.brandId, userId, TODAY))!));
const owner = <T,>(fn: (tx: Tx, a: AccessContext) => Promise<T>) => as(b.ownerId, fn);

async function join(email: string, roles: Parameters<typeof invite>[2]["roles"]) {
  const { token } = await owner((tx, a) => invite(tx, b.brandId, { fullName: email.split("@")[0]!, email, mobile: "012-345 0000", mobileCallingCode: "+60", roles }, a));
  const id = crypto.randomUUID();
  await withBrand(db, { userId: id }, (tx) => tx.query("INSERT INTO users (id, email, name) VALUES ($1, $2, $2)", [id, email]));
  const r = await withBrand(db, { brandId: b.brandId, userId: id }, (tx) => acceptInvitation(tx, token, { id, email }, { fullName: `Name of ${email}`, mobile: "0123450000", mobileCallingCode: "60" }));
  return { user: { id }, membershipId: r.membershipId };
}
let n = 0;
const newLead = () => withBrand(db, { brandId: b.brandId }, async (tx) =>
  (await intakeLead(tx, b.brandId, { sourceId, name: `Parent ${++n}`, phone: `0123${String(100000 + n)}` }, { type: "system" })).leadId);

beforeAll(async () => {
  db = await makeDb();
  b = await createBrand(db, { owner: { email: "owner@ho.test", name: "HO Owner" }, brand: { name: "HO Co", slug: "ho-co", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
  const masterId = crypto.randomUUID();
  await withBrand(db, { userId: masterId }, async (tx) => {
    await tx.query("SELECT set_config('app.platform', 'master', true)");
    await tx.query("INSERT INTO users (id, email, name, platform_role) VALUES ($1, 'admin@ho.test', 'Admin', 'master')", [masterId]);
  });
  await withPlatform(db, { masterId, brandId: b.brandId, mode: "write", reason: "tests" }, (tx) => tx.query("UPDATE brands SET package_id = 'global' WHERE id = $1", [b.brandId]));
  await owner(async (tx, a) => {
    usj = await saveBranch(tx, b.brandId, { name: "USJ", type: "partner", status: "open", countryCode: "MY", town: "Subang Jaya", state: "Selangor" }, a);
    setia = await saveBranch(tx, b.brandId, { name: "Setia Alam", type: "partner", status: "open", countryCode: "MY", town: "Shah Alam", state: "Selangor" }, a);
    kk = await saveBranch(tx, b.brandId, { name: "Kota Kinabalu", type: "partner", status: "open", countryCode: "MY", town: "Kota Kinabalu", state: "Sabah" }, a);
    pipelineId = (await tx.query<{ id: string }>("SELECT id FROM pipelines WHERE brand_id = $1 ORDER BY position LIMIT 1", [b.brandId]))[0]!.id;
    sourceId = await addSource(tx, b.brandId, { key: "web", name: "Website", kind: "form", pipelineKey: (await tx.query<{ key: string }>("SELECT key FROM pipelines WHERE id = $1", [pipelineId]))[0]!.key }, { type: "user", id: b.ownerId });
  });
  siva = await join("siva@ho.test", [{ role: "sales", scopeType: "pipeline", scopeId: pipelineId }]);
  usjMgr = await join("usj@ho.test", [{ role: "branch_manager", scopeType: "unit", scopeId: usj }]);
  setiaMgr = await join("setia@ho.test", [{ role: "branch_manager", scopeType: "unit", scopeId: setia }]);
}, 120_000);

describe("Mika's hand-overs", () => {
  it("open once per lead and alert the pipeline team when nobody owns the lead", async () => {
    const lead = await newLead();
    await withBrand(db, { brandId: b.brandId }, (tx) => tx.query("UPDATE leads SET owner_membership_id = NULL WHERE id = $1", [lead]));
    const a = await withBrand(db, { brandId: b.brandId }, (tx) => openMikaHandoff(tx, b.brandId, lead, null, "asked about fees"));
    expect(a!.recipients.map((r) => r.membershipId)).toEqual([siva.membershipId]);
    expect(await withBrand(db, { brandId: b.brandId }, (tx) => openMikaHandoff(tx, b.brandId, lead, null, "again"))).toBeNull();
    expect(await as(siva.user.id, (tx, x) => waitingHandoffCount(tx, x, ["MY"]))).toBeGreaterThan(0);
    // Siva takes it: the lead becomes his; Done closes it.
    await as(siva.user.id, (tx, x) => takeHandoff(tx, x, ["MY"], a!.handoffId));
    await expect(as(siva.user.id, (tx, x) => takeHandoff(tx, x, ["MY"], a!.handoffId))).rejects.toThrow(/already taken/);
    const ownerNow = await withBrand(db, { brandId: b.brandId }, (tx) => tx.query<{ o: string }>("SELECT owner_membership_id AS o FROM leads WHERE id = $1", [lead]));
    expect(ownerNow[0]!.o).toBe(siva.membershipId);
    await as(siva.user.id, (tx, x) => closeHandoff(tx, x, ["MY"], a!.handoffId));
    expect((await owner((tx, x) => listHandoffs(tx, x, ["MY"], "closed"))).some((h) => h.id === a!.handoffId && h.status === "done")).toBe(true);
  });

  it("the lead's owner is alerted first", async () => {
    const lead = await newLead();
    await withBrand(db, { brandId: b.brandId }, (tx) => tx.query("UPDATE leads SET owner_membership_id = $2 WHERE id = $1", [lead, usjMgr.membershipId]));
    const r = await withBrand(db, { brandId: b.brandId }, (tx) => handoffRecipients(tx, b.brandId, lead, "mika", null));
    expect(r.map((x) => x.membershipId)).toEqual([usjMgr.membershipId]);
  });
});

describe("Give to someone", () => {
  it("gives a taken hand-off to someone in another pipeline, moving the lead there; it waits for them", async () => {
    const lead = await newLead();
    const other = await owner(async (tx) => {
      const key = "licensing";
      await tx.query(`INSERT INTO pipelines (brand_id, key, name, position, active) VALUES ($1, $2, 'Licensing', 9, true) ON CONFLICT DO NOTHING`, [b.brandId, key]);
      const pid = (await tx.query<{ id: string }>("SELECT id FROM pipelines WHERE brand_id = $1 AND key = $2", [b.brandId, key]))[0]!.id;
      await tx.query(`INSERT INTO stages (brand_id, pipeline_id, key, name, position) VALUES ($1, $2, 'new', 'New', 1) ON CONFLICT DO NOTHING`, [b.brandId, pid]);
      return pid;
    });
    const rosy = await join("rosy@ho.test", [{ role: "sales", scopeType: "pipeline", scopeId: other }]);
    const h = (await withBrand(db, { brandId: b.brandId }, (tx) => openMikaHandoff(tx, b.brandId, lead, null, "asked about investment")))!;
    await owner((tx, a) => takeHandoff(tx, a, ["MY"], h.handoffId));
    const choices = await owner((tx, a) => giveChoices(tx, a, ["MY"], lead));
    const r = choices.find((c) => c.membershipId === rosy.membershipId)!;
    expect(r.moveTo?.id).toBe(other);
    expect(choices.find((c) => c.membershipId === siva.membershipId)?.moveTo).toBeNull();   // Siva works this pipeline
    await expect(as(usjMgr.user.id, (tx, a) => giveLead(tx, a, ["MY"], lead, rosy.membershipId, other, ""))).rejects.toThrow(HandoffError);
    const alert = await owner((tx, a) => giveLead(tx, a, ["MY"], lead, rosy.membershipId, other, "please call her"));
    expect(alert.kind).toBe("given");
    expect(alert.recipients.map((x) => x.membershipId)).toEqual([rosy.membershipId]);
    // Rosy sees it waiting in her queue, the lead is in Licensing and hers, and she can take it.
    const q = await as(rosy.user.id, (tx, a) => listHandoffs(tx, a, ["MY"], "open"));
    expect(q.map((x) => [x.id, x.status])).toEqual([[h.handoffId, "waiting"]]);
    expect(q[0]!.for_names).toEqual(["Name of rosy@ho.test"]);
    expect(q[0]!.reason).toBe("Given by HO Owner to Name of rosy@ho.test: please call her");
    const l = await withBrand(db, { brandId: b.brandId }, (tx) => tx.query<{ pipeline_id: string; o: string }>("SELECT pipeline_id, owner_membership_id AS o FROM leads WHERE id = $1", [lead]));
    expect(l[0]).toEqual({ pipeline_id: other, o: rosy.membershipId });
    await as(rosy.user.id, (tx, a) => takeHandoff(tx, a, ["MY"], h.handoffId));
  });
});

describe("Branch hand-offs", () => {
  it("suggests the nearest branch; only people who may reassign can hand over", async () => {
    const lead = await newLead();
    const choices = await withBrand(db, { brandId: b.brandId }, (tx) => branchChoices(tx, b.brandId, lead, usj));
    expect(choices.find((c) => c.suggested)!.name).toBe("Setia Alam");   // same state as USJ
    await expect(as(usjMgr.user.id, (tx, x) => handToBranch(tx, x, ["MY"], lead, setia, ""))).rejects.toThrow(HandoffError);
  });

  it("the clock runs out: next nearest branch, then back to HQ to the person who handed it", async () => {
    await owner((tx, a) => saveHandoffSettings(tx, a, { minutes: 15, email: true, whatsapp: false }));
    expect((await withBrand(db, { brandId: b.brandId }, (tx) => getHandoffSettings(tx, b.brandId))).whatsapp).toBe(false);
    const lead = await newLead();
    const first = await owner((tx, a) => handToBranch(tx, a, ["MY"], lead, usj, "lives in Subang"));
    expect(first.recipients.map((r) => r.membershipId)).toEqual([usjMgr.membershipId]);
    expect(first.minutes).toBe(15);
    // Not yet due.
    expect(await expireHandoff(db, b.brandId, first.handoffId)).toBeNull();
    const backdate = () => withBrand(db, { brandId: b.brandId }, (tx) => tx.query("UPDATE handoffs SET due_at = now() - interval '1 minute' WHERE lead_id = $1 AND status = 'waiting'", [lead]));
    await backdate();
    expect((await dueHandoffs(db)).some((d) => d.id === first.handoffId)).toBe(true);
    const second = (await expireHandoff(db, b.brandId, first.handoffId))!;
    expect(second.kind).toBe("branch");
    expect(second.unitName).toBe("Setia Alam");
    expect(second.recipients.map((r) => r.membershipId)).toEqual([setiaMgr.membershipId]);
    await backdate();
    const third = (await expireHandoff(db, b.brandId, second.handoffId))!;
    expect(third.unitName).toBe("Kota Kinabalu");
    await backdate();
    const back = (await expireHandoff(db, b.brandId, third.handoffId))!;
    expect(back.kind).toBe("returned");
    const l = await withBrand(db, { brandId: b.brandId }, (tx) => tx.query<{ type: string; owner: string }>(
      "SELECT u.type, l.owner_membership_id AS owner FROM leads l JOIN units u ON u.id = l.unit_id WHERE l.id = $1", [lead]));
    expect(l[0]!.type).toBe("hq");
    const ownerMembership = await withBrand(db, { brandId: b.brandId }, (tx) => tx.query<{ id: string }>("SELECT id FROM memberships WHERE brand_id = $1 AND is_owner", [b.brandId]));
    expect(back.recipients.map((r) => r.membershipId)).toEqual([ownerMembership[0]!.id]);
  });

  it("taking it at the branch stops the clock", async () => {
    const lead = await newLead();
    const h = await owner((tx, a) => handToBranch(tx, a, ["MY"], lead, usj, ""));
    await as(usjMgr.user.id, (tx, x) => takeHandoff(tx, x, ["MY"], h.handoffId));
    await withBrand(db, { brandId: b.brandId }, (tx) => tx.query("UPDATE handoffs SET due_at = now() - interval '1 minute' WHERE id = $1", [h.handoffId]));
    expect(await expireHandoff(db, b.brandId, h.handoffId)).toBeNull();
    // Someone at another branch can't take or close it.
    await expect(as(setiaMgr.user.id, (tx, x) => closeHandoff(tx, x, ["MY"], h.handoffId))).rejects.toThrow(HandoffError);
  });
});
