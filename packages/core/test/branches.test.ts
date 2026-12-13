import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { makeDb, closeDbs } from "./db";
import {
  withBrand, withPlatform, createBrand, loadAccess, invite, acceptInvitation, setRoles, removeMember, saveBranch, listBranches,
  listLeads, BranchError, TeamError, LimitReached, suspendBranch, resumeBranch, deleteBranch, platformBranchAction,
  type Database, type AccessContext, type Tx,
} from "../src";

let db: Database;
let brand: Awaited<ReturnType<typeof createBrand>>;
const TODAY = "2026-12-13";
afterAll(closeDbs);

const as = <T,>(userId: string, fn: (tx: Tx, a: AccessContext) => Promise<T>) =>
  withBrand(db, { brandId: brand.brandId, userId }, async (tx) => fn(tx, (await loadAccess(tx, brand.brandId, userId, TODAY))!));
const owner = <T,>(fn: (tx: Tx, a: AccessContext) => Promise<T>) => as(brand.ownerId, fn);

async function join(inviterId: string, email: string, roles: Parameters<typeof invite>[2]["roles"]) {
  const { token } = await as(inviterId, (tx, a) => invite(tx, brand.brandId, { fullName: email.split("@")[0]!, email, mobile: "0123450000", mobileCallingCode: "60", roles, canSeePrices: roles.some((r) => r.role === "branch_owner") }, a));
  const id = crypto.randomUUID();
  await withBrand(db, { userId: id }, (tx) => tx.query("INSERT INTO users (id, email, name) VALUES ($1, $2, $2)", [id, email]));
  const r = await withBrand(db, { brandId: brand.brandId, userId: id }, (tx) => acceptInvitation(tx, token, { id, email }, { fullName: email, mobile: "0123450000", mobileCallingCode: "60" }));
  return { userId: id, membershipId: r.membershipId };
}

let cheras: string, puchong: string, klang: string;
let masterId: string;

beforeAll(async () => {
  db = await makeDb();
  brand = await createBrand(db, { owner: { email: "hq@ciy.test", name: "HQ Owner" }, brand: { name: "CIY Test", slug: "ciy-test", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
  masterId = crypto.randomUUID();
  await withBrand(db, { userId: masterId }, async (tx) => {
    await tx.query("SELECT set_config('app.platform', 'master', true)");
    await tx.query("INSERT INTO users (id, email, name, platform_role) VALUES ($1, 'm-br@rakancode.test', 'Admin', 'master')", [masterId]);
  });
  await withPlatform(db, { masterId, brandId: brand.brandId, mode: "write", reason: "test" }, (tx) => tx.query("UPDATE brands SET package_id = 'global' WHERE id = $1", [brand.brandId]));
});

describe("branches", () => {
  it("owners add and change centres; HQ stays HQ; bad input is refused", async () => {
    cheras = await owner((tx, a) => saveBranch(tx, brand.brandId, { name: "CIY.Club Cheras", type: "partner", status: "open", countryCode: "MY", town: "Cheras", state: "Selangor", postcode: "43200", contactPhone: "012-345 6789" }, a));
    puchong = await owner((tx, a) => saveBranch(tx, brand.brandId, { name: "CIY.Club Puchong", type: "hq_managed", status: "open", countryCode: "MY" }, a));
    klang = await owner((tx, a) => saveBranch(tx, brand.brandId, { name: "CIY.Club Klang", type: "partner", status: "coming_soon", countryCode: "MY" }, a));
    const list = await owner((tx) => listBranches(tx, brand.brandId));
    expect(list.map((b) => b.name)).toEqual(["CIY Test HQ", "CIY.Club Cheras", "CIY.Club Klang", "CIY.Club Puchong"]);
    expect(list.find((b) => b.id === cheras)).toMatchObject({ type: "partner", contact_phone: "60123456789", postcode: "43200" });
    const hq = list[0]!;
    await owner((tx, a) => saveBranch(tx, brand.brandId, { id: hq.id, name: "CIY.Club HQ", type: "partner", status: "open", countryCode: "MY" }, a));
    expect((await owner((tx) => listBranches(tx, brand.brandId)))[0]).toMatchObject({ name: "CIY.Club HQ", type: "hq" });
    await expect(owner((tx, a) => saveBranch(tx, brand.brandId, { id: hq.id, name: "HQ", type: "hq", status: "closed", countryCode: "MY" }, a))).rejects.toThrow(/HQ can't be closed/);
    await expect(owner((tx, a) => saveBranch(tx, brand.brandId, { name: "X", type: "partner", status: "open", countryCode: "MY" }, a))).rejects.toBeInstanceOf(BranchError);
    await expect(owner((tx, a) => saveBranch(tx, brand.brandId, { name: "Second HQ", type: "hq", status: "open", countryCode: "MY" }, a))).rejects.toBeInstanceOf(BranchError);
    await expect(owner((tx, a) => saveBranch(tx, brand.brandId, { name: "Abroad", type: "partner", status: "open", countryCode: "SG" }, a))).rejects.toThrow(/countries/);
  });

  it("the package's branch limit applies", async () => {
    const small = await createBrand(db, { owner: { email: "small@x.test", name: "Small" }, brand: { name: "Small Co", slug: "small-co", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
    const s = <T,>(fn: (tx: Tx, a: AccessContext) => Promise<T>) => withBrand(db, { brandId: small.brandId, userId: small.ownerId }, async (tx) => fn(tx, (await loadAccess(tx, small.brandId, small.ownerId, TODAY))!));
    await s((tx, a) => saveBranch(tx, small.brandId, { name: "One", type: "branch", status: "open", countryCode: "MY" }, a));
    await expect(s((tx, a) => saveBranch(tx, small.brandId, { name: "Two", type: "branch", status: "open", countryCode: "MY" }, a))).rejects.toBeInstanceOf(LimitReached);
  });
});

describe("branch owners and multi-branch roles", () => {
  let bo: { userId: string; membershipId: string };
  it("one person can own several branches; prices on by default for owners", async () => {
    bo = await join(brand.ownerId, "sublicensee@ciy.test", [{ role: "branch_owner", scopeType: "unit", scopeId: cheras }, { role: "branch_owner", scopeType: "unit", scopeId: klang }]);
    const a = await withBrand(db, { brandId: brand.brandId, userId: bo.userId }, (tx) => loadAccess(tx, brand.brandId, bo.userId, TODAY));
    expect(a!.grants.map((g) => (g.scope as { id: string }).id).sort()).toEqual([cheras, klang].sort());
    expect(a!.canSeePrices).toBe(true);
    const list = await owner((tx) => listBranches(tx, brand.brandId));
    expect(list.find((b) => b.id === cheras)!.owners).toEqual(["sublicensee@ciy.test"]);
    expect(list.find((b) => b.id === klang)!.owners).toEqual(["sublicensee@ciy.test"]);
  });

  it("a branch owner invites staff into their own branches, only with roles below their own", async () => {
    const coach = await join(bo.userId, "coach@ciy.test", [{ role: "sales", scopeType: "unit", scopeId: cheras }]);
    expect(coach.membershipId).toBeTruthy();
    await join(bo.userId, "manager@ciy.test", [{ role: "branch_manager", scopeType: "unit", scopeId: cheras }, { role: "branch_manager", scopeType: "unit", scopeId: klang }]);
    const tryInvite = (email: string, roles: Parameters<typeof invite>[2]["roles"]) =>
      as(bo.userId, (tx, a) => invite(tx, brand.brandId, { fullName: "X Person", email, mobile: "0123450001", mobileCallingCode: "60", roles }, a));
    await expect(tryInvite("a@ciy.test", [{ role: "sales", scopeType: "unit", scopeId: puchong }])).rejects.toThrow(/your own branches/);
    await expect(tryInvite("b@ciy.test", [{ role: "sales", scopeType: "brand" }])).rejects.toThrow(/your own branches/);
    await expect(tryInvite("c@ciy.test", [{ role: "admin", scopeType: "unit", scopeId: cheras }])).rejects.toThrow(/below your own/);
    await expect(tryInvite("d@ciy.test", [{ role: "branch_owner", scopeType: "unit", scopeId: cheras }])).rejects.toThrow(/below your own/);
    await expect(tryInvite("e@ciy.test", [{ role: "marketing", scopeType: "unit", scopeId: cheras }])).rejects.toThrow(/below your own/);
  });

  it("a branch owner manages only people in their branches", async () => {
    const hqStaff = await join(brand.ownerId, "puchong-staff@ciy.test", [{ role: "sales", scopeType: "unit", scopeId: puchong }]);
    const mine = await join(brand.ownerId, "cheras-staff@ciy.test", [{ role: "sales", scopeType: "unit", scopeId: cheras }]);
    await expect(as(bo.userId, (tx, a) => removeMember(tx, brand.brandId, hqStaff.membershipId, a))).rejects.toThrow(/own branches/);
    await expect(as(bo.userId, (tx, a) => setRoles(tx, brand.brandId, mine.membershipId, [{ role: "sales", scopeType: "unit", scopeId: puchong }], null, a))).rejects.toThrow(/own branches/);
    await as(bo.userId, (tx, a) => setRoles(tx, brand.brandId, mine.membershipId, [{ role: "sales", scopeType: "unit", scopeId: cheras }, { role: "sales", scopeType: "unit", scopeId: klang }], null, a));
    await as(bo.userId, (tx, a) => removeMember(tx, brand.brandId, mine.membershipId, a));
    await expect(as(bo.userId, (tx, a) => removeMember(tx, brand.brandId, brand.membershipId, a))).rejects.toBeInstanceOf(TeamError);
  });

  it("a branch owner sees only their branches' leads", async () => {
    await owner(async (tx) => {
      const p = (await tx.query<{ id: string; stage: string }>("SELECT p.id, (SELECT id FROM stages WHERE pipeline_id = p.id ORDER BY position LIMIT 1) AS stage FROM pipelines p LIMIT 1"))[0]!;
      for (const [name, unit] of [["Cheras parent", cheras], ["Klang parent", klang], ["Puchong parent", puchong]] as const) {
        await tx.query("INSERT INTO leads (brand_id, pipeline_id, stage_id, country_code, unit_id, name, phone) VALUES ($1, $2, $3, 'MY', $4, $5, $6)",
          [brand.brandId, p.id, p.stage, unit, name, `6011${Math.floor(1e7 + Math.random() * 8e7)}`]);
      }
    });
    const seen = await as(bo.userId, (tx, a) => listLeads(tx, a, ["MY"], {}));
    expect(seen.map((l) => l.name).sort()).toEqual(["Cheras parent", "Klang parent"]);
  });
});

describe("suspending and deleting branches", () => {
  const leadsOf = async (userId: string) => (await as(userId, (tx, a) => listLeads(tx, a, ["MY"], {}))).map((l) => l.name).sort();
  let bo: string, mgr: string, director: string;

  beforeAll(async () => {
    bo = (await owner((tx) => tx.query<{ user_id: string }>("SELECT m.user_id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = 'sublicensee@ciy.test'")))[0]!.user_id;
    mgr = (await owner((tx) => tx.query<{ user_id: string }>("SELECT m.user_id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = 'manager@ciy.test'")))[0]!.user_id;
    director = (await join(brand.ownerId, "director@ciy.test", [{ role: "manager", scopeType: "brand" }])).userId;
  });

  it("only HQ and the branch's own Branch owner may suspend or delete; a Manager may not", async () => {
    await expect(as(director, (tx, a) => suspendBranch(tx, brand.brandId, klang, a))).rejects.toThrow(/Only HQ or this branch's owner/);
    await expect(as(mgr, (tx, a) => suspendBranch(tx, brand.brandId, klang, a))).rejects.toThrow(/Only HQ or this branch's owner/);
    await expect(as(bo, (tx, a) => suspendBranch(tx, brand.brandId, puchong, a))).rejects.toThrow(/Only HQ or this branch's owner/);
  });

  it("suspended by its Branch owner: staff lose access, the owner keeps it and resumes", async () => {
    expect(await leadsOf(mgr)).toEqual(["Cheras parent", "Klang parent"]);
    await as(bo, (tx, a) => suspendBranch(tx, brand.brandId, klang, a));
    expect(await leadsOf(mgr)).toEqual(["Cheras parent"]);
    expect(await leadsOf(bo)).toEqual(["Cheras parent", "Klang parent"]);
    await as(bo, (tx, a) => resumeBranch(tx, brand.brandId, klang, a));
    expect(await leadsOf(mgr)).toEqual(["Cheras parent", "Klang parent"]);
  });

  it("suspended by HQ: the Branch owner loses access too, and only HQ resumes", async () => {
    await owner((tx, a) => suspendBranch(tx, brand.brandId, cheras, a));
    expect(await leadsOf(bo)).toEqual(["Klang parent"]);
    await expect(as(bo, (tx, a) => resumeBranch(tx, brand.brandId, cheras, a))).rejects.toThrow(/only HQ can resume/);
    // Editing a suspended branch doesn't lift the suspension.
    await owner((tx, a) => saveBranch(tx, brand.brandId, { id: cheras, name: "CIY.Club Cheras", type: "partner", status: "open", countryCode: "MY" }, a));
    expect(await leadsOf(bo)).toEqual(["Klang parent"]);
    await owner((tx, a) => resumeBranch(tx, brand.brandId, cheras, a));
    expect(await leadsOf(bo)).toEqual(["Cheras parent", "Klang parent"]);
  });

  it("the Master Admin can suspend, resume and delete from the Platform console", async () => {
    await platformBranchAction(db, masterId, brand.brandId, klang, "suspend", "Sublicence fees overdue");
    expect(await leadsOf(bo)).toEqual(["Cheras parent"]);
    await platformBranchAction(db, masterId, brand.brandId, klang, "resume", "Paid");
    expect(await leadsOf(bo)).toEqual(["Cheras parent", "Klang parent"]);
    const log = await withBrand(db, { userId: masterId }, async (tx) => {
      await tx.query("SELECT set_config('app.platform', 'master', true)");
      return tx.query<{ reason: string }>("SELECT reason FROM platform_access_log WHERE brand_id = $1 ORDER BY at", [brand.brandId]);
    });
    expect(log.map((l) => l.reason)).toEqual(expect.arrayContaining(["Sublicence fees overdue", "Paid"]));
    const empty = await owner((tx, a) => saveBranch(tx, brand.brandId, { name: "Never opened", type: "partner", status: "coming_soon", countryCode: "MY" }, a));
    await platformBranchAction(db, masterId, brand.brandId, empty, "delete", "Created by mistake");
    expect((await owner((tx) => listBranches(tx, brand.brandId))).some((b) => b.id === empty)).toBe(false);
  });

  it("only empty branches are deleted; a Branch owner can delete their own empty branch", async () => {
    await expect(owner((tx, a) => deleteBranch(tx, brand.brandId, cheras, a))).rejects.toThrow(/can't be deleted. Suspend or close it instead/);
    const spare = await owner((tx, a) => saveBranch(tx, brand.brandId, { name: "CIY.Club Spare", type: "partner", status: "coming_soon", countryCode: "MY" }, a));
    const boMembership = (await owner((tx) => tx.query<{ id: string }>("SELECT m.id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = 'sublicensee@ciy.test'")))[0]!.id;
    await owner((tx, a) => setRoles(tx, brand.brandId, boMembership, [cheras, klang, spare].map((id) => ({ role: "branch_owner", scopeType: "unit" as const, scopeId: id })), null, a));
    await as(bo, (tx, a) => deleteBranch(tx, brand.brandId, spare, a));
    const left = await owner((tx) => tx.query("SELECT 1 FROM role_assignments WHERE scope_id = $1 AND ended_at IS NULL", [spare]));
    expect(left).toHaveLength(0);
    const hqId = (await owner((tx) => listBranches(tx, brand.brandId)))[0]!.id;
    await expect(owner((tx, a) => suspendBranch(tx, brand.brandId, hqId, a))).rejects.toThrow(/HQ can't/);
  });
});
