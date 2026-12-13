import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { makeDb, closeDbs } from "./db";
import {
  withBrand, withPlatform, createBrand, loadAccess, invite, acceptInvitation, setRoles, removeMember, saveBranch, listBranches,
  listLeads, BranchError, TeamError, LimitReached, type Database, type AccessContext, type Tx,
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

beforeAll(async () => {
  db = await makeDb();
  brand = await createBrand(db, { owner: { email: "hq@ciy.test", name: "HQ Owner" }, brand: { name: "CIY Test", slug: "ciy-test", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
  const masterId = crypto.randomUUID();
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
