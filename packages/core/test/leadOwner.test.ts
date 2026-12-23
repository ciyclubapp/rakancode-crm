import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { makeDb, closeDbs } from "./db";
import { withBrand, createBrand, loadAccess, invite, acceptInvitation, addPipeline, addSource, intakeLead, leadOwnerSettings, setLeadOwner, changePackage, type Database } from "../src";

let db: Database;
let brand: Awaited<ReturnType<typeof createBrand>>;
let b2bId: string, source: string, rosy: string, siva: string;
const system = { type: "system" as const, id: "test" };
afterAll(closeDbs);

async function join(email: string) {
  const access = (await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => loadAccess(tx, brand.brandId, brand.ownerId, new Date().toISOString().slice(0, 10))))!;
  const { token } = await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => invite(tx, brand.brandId, { fullName: email.split("@")[0]!, email, mobile: "012-345 0000", mobileCallingCode: "+60", roles: [{ role: "sales", scopeType: "pipeline", scopeId: b2bId }] }, access));
  const id = crypto.randomUUID();
  await withBrand(db, { userId: id }, (tx) => tx.query("INSERT INTO users (id, email, name) VALUES ($1, $2, $2)", [id, email]));
  return (await withBrand(db, { brandId: brand.brandId, userId: id }, (tx) => acceptInvitation(tx, token, { id, email }, { fullName: email, mobile: "0123450000", mobileCallingCode: "60" }))).membershipId;
}
let n = 0;
async function newLeadOwner(): Promise<string | null> {
  return withBrand(db, { brandId: brand.brandId }, async (tx) => {
    const r = await intakeLead(tx, brand.brandId, { sourceId: source, name: "Lead", phone: `6012000${1000 + n++}`, email: null, countryCode: "MY" }, system);
    return (await tx.query<{ o: string | null }>("SELECT owner_membership_id AS o FROM leads WHERE id = $1", [r.leadId]))[0]!.o;
  });
}

beforeAll(async () => {
  db = await makeDb();
  brand = await createBrand(db, { owner: { email: "owner@route.test", name: "Owner" }, brand: { name: "Route Co", slug: "route-co", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
  const masterId = crypto.randomUUID();
  await withBrand(db, { userId: masterId }, async (tx) => {
    await tx.query("SELECT set_config('app.platform', 'master', true)");
    await tx.query("INSERT INTO users (id, email, name, platform_role) VALUES ($1, 'admin@route.test', 'Admin', 'master')", [masterId]);
  });
  await changePackage(db, masterId, brand.brandId, "global", "Lead owner test");
  await withBrand(db, { brandId: brand.brandId }, async (tx) => {
    b2bId = await addPipeline(tx, brand.brandId, "ciyclub_b2b", system);
    source = await addSource(tx, brand.brandId, { key: "b2b-form", name: "B2B form", kind: "form", pipelineKey: "b2b" }, system);
  });
  rosy = await join("rosy@route.test");
  siva = await join("siva@route.test");
}, 180_000);

describe("who receives a new lead", () => {
  it("shares between people whose role is for this pipeline", async () => {
    expect([await newLeadOwner(), await newLeadOwner()].sort()).toEqual([rosy, siva].sort());
  });
  it("gives every new lead to the chosen person, and skips them when unavailable", async () => {
    await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => setLeadOwner(tx, brand.brandId, b2bId, rosy, { type: "user", id: brand.ownerId }));
    expect([await newLeadOwner(), await newLeadOwner(), await newLeadOwner()]).toEqual([rosy, rosy, rosy]);
    const s = await withBrand(db, { brandId: brand.brandId }, (tx) => leadOwnerSettings(tx, brand.brandId));
    expect(s.pipelines.find((p) => p.id === b2bId)!.lead_owner_id).toBe(rosy);
    await withBrand(db, { brandId: brand.brandId }, (tx) => tx.query("UPDATE memberships SET available_for_leads = false WHERE id = $1", [rosy]));
    expect(await newLeadOwner()).toBe(siva);
  });
});
