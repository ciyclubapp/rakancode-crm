import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { makeDb, closeDbs } from "./db";
import {
  withBrand, withPlatform, createBrand, loadAccess, can, invite, invitationForToken, acceptInvitation, revokeInvitation, setRoles,
  updateMember, removeMember, renameRole, saveCustomRole, listRoles, listTeam, addSource, intakeLead, LimitReached, TeamError,
  type Database, type AccessContext, type Tx,
} from "../src";

let db: Database;
let starter: Awaited<ReturnType<typeof createBrand>>;
let network: Awaited<ReturnType<typeof createBrand>>;
const TODAY = "2026-12-13";

afterAll(closeDbs);

async function setPackage(brandId: string, pkg: string) {
  const masterId = crypto.randomUUID();
  await withBrand(db, { userId: masterId }, async (tx) => {
    await tx.query("SELECT set_config('app.platform', 'master', true)");
    await tx.query("INSERT INTO users (id, email, name, platform_role) VALUES ($1, $2, 'Admin', 'master')", [masterId, `admin-${masterId}@rakancode.test`]);
  });
  await withPlatform(db, { masterId, brandId, mode: "write", reason: "test set-up" }, (tx) => tx.query("UPDATE brands SET package_id = $2 WHERE id = $1", [brandId, pkg]));
}

/** A signed-up person (sign-in account mirrored into users). */
async function person(email: string): Promise<{ id: string; email: string }> {
  const id = crypto.randomUUID();
  await withBrand(db, { userId: id }, (tx) => tx.query("INSERT INTO users (id, email, name) VALUES ($1, $2, $2)", [id, email]));
  return { id, email };
}

const as = <T,>(brandId: string, userId: string, fn: (tx: Tx, a: AccessContext) => Promise<T>) =>
  withBrand(db, { brandId, userId }, async (tx) => fn(tx, (await loadAccess(tx, brandId, userId, TODAY))!));

async function join(brandId: string, inviterId: string, email: string, roles: Parameters<typeof invite>[2]["roles"], extra: Partial<Parameters<typeof invite>[2]> = {}) {
  const { token } = await as(brandId, inviterId, (tx, a) => invite(tx, brandId, { fullName: email.split("@")[0]!, email, mobile: "012-345 0000", mobileCallingCode: "+60", roles, ...extra }, a));
  const u = await person(email);
  const r = await withBrand(db, { brandId, userId: u.id }, (tx) => acceptInvitation(tx, token, u, { fullName: `Name of ${email}`, mobile: "0123450000", mobileCallingCode: "60" }));
  return { user: u, membershipId: r.membershipId };
}

beforeAll(async () => {
  db = await makeDb();
  starter = await createBrand(db, { owner: { email: "owner@starter.test", name: "Starter Owner", mobile: "012-111 2222" },
    brand: { name: "Starter Co", slug: "starter-co", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
  network = await createBrand(db, { owner: { email: "owner@network.test", name: "Network Owner" },
    brand: { name: "Network Co", slug: "network-co", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
  await setPackage(network.brandId, "network");
});

describe("inviting", () => {
  it("owner invites a Sales person; the link names the brand and works once, for that email only", async () => {
    const { token } = await as(starter.brandId, starter.ownerId, (tx, a) => invite(tx, starter.brandId,
      { fullName: "Rosy Tan", email: "Rosy@Example.com", mobile: "+60 12-345 6789", mobileCallingCode: "60", roles: [{ role: "sales", scopeType: "brand" }], canSeePrices: true, staffId: "6017" }, a));
    const view = await withBrand(db, {}, (tx) => invitationForToken(tx, token));
    expect(view).toMatchObject({ brandName: "Starter Co", email: "rosy@example.com", fullName: "Rosy Tan", mobile: "60123456789" });

    const stranger = await person("someone-else@example.com");
    await expect(withBrand(db, { brandId: starter.brandId, userId: stranger.id }, (tx) => acceptInvitation(tx, token, stranger, { fullName: "X", mobile: "0123456789", mobileCallingCode: "60" })))
      .rejects.toThrow(/for rosy@example.com/);

    const rosy = await person("rosy@example.com");
    const r = await withBrand(db, { brandId: starter.brandId, userId: rosy.id }, (tx) => acceptInvitation(tx, token, rosy, { fullName: "Rosy Tan", mobile: "012-345 6789", mobileCallingCode: "60", language: "ms" }));
    const access = await withBrand(db, { brandId: starter.brandId, userId: rosy.id }, (tx) => loadAccess(tx, starter.brandId, rosy.id, TODAY));
    expect(access!.membershipId).toBe(r.membershipId);
    expect(can(access!, "leads.view_own")).toBe(true);
    expect(can(access!, "users.manage")).toBe(false);
    expect(can(access!, "prices.see")).toBe(true);        // the tick
    expect(access!.staffId).toBe("6017");
    expect(await withBrand(db, {}, (tx) => invitationForToken(tx, token))).toBeNull();   // used
    const team = await as(starter.brandId, starter.ownerId, (tx) => listTeam(tx, starter.brandId));
    expect(team.map((m) => m.full_name)).toEqual(["Starter Owner", "Rosy Tan"]);
    expect(team[0]!.mobile).toBe("60121112222");
    expect(team[1]!.roles[0]).toMatchObject({ role: "sales", name: "Sales" });
  });

  it("Starter: 3 people, open invitations included; a pipeline limit needs Business", async () => {
    await as(starter.brandId, starter.ownerId, (tx, a) => invite(tx, starter.brandId, { fullName: "Third", email: "third@example.com", mobile: "0123450001", mobileCallingCode: "60", roles: [{ role: "viewer", scopeType: "brand" }] }, a));
    await expect(as(starter.brandId, starter.ownerId, (tx, a) => invite(tx, starter.brandId, { fullName: "Fourth", email: "fourth@example.com", mobile: "0123450002", mobileCallingCode: "60", roles: [{ role: "viewer", scopeType: "brand" }] }, a)))
      .rejects.toThrow(LimitReached);
    const pipeline = await as(starter.brandId, starter.ownerId, async (tx) => (await tx.query<{ id: string }>("SELECT id FROM pipelines LIMIT 1"))[0]!.id);
    const inv = await as(starter.brandId, starter.ownerId, async (tx) => (await tx.query<{ id: string }>("SELECT id FROM invitations WHERE email = 'third@example.com'"))[0]!.id);
    await as(starter.brandId, starter.ownerId, (tx, a) => revokeInvitation(tx, starter.brandId, inv, a));
    await expect(as(starter.brandId, starter.ownerId, (tx, a) => invite(tx, starter.brandId, { fullName: "Pat", email: "p@example.com", mobile: "0123450003", mobileCallingCode: "60", roles: [{ role: "sales", scopeType: "pipeline", scopeId: pipeline }] }, a)))
      .rejects.toThrow(/Business package/);
  });

  it("an Admin invites Sales but not a Manager; Sales can't invite at all; nobody gives the owner role", async () => {
    const admin = await join(network.brandId, network.ownerId, "admin@network.test", [{ role: "admin", scopeType: "brand" }]);
    const sales = await join(network.brandId, admin.user.id, "sales1@network.test", [{ role: "sales", scopeType: "brand" }]);
    await expect(as(network.brandId, admin.user.id, (tx, a) => invite(tx, network.brandId, { fullName: "Boss", email: "boss@network.test", mobile: "0123450009", mobileCallingCode: "60", roles: [{ role: "manager", scopeType: "brand" }] }, a)))
      .rejects.toThrow(/more access than your own/);
    await expect(as(network.brandId, sales.user.id, (tx, a) => invite(tx, network.brandId, { fullName: "Friend", email: "friend@network.test", mobile: "0123450008", mobileCallingCode: "60", roles: [{ role: "viewer", scopeType: "brand" }] }, a)))
      .rejects.toThrow(TeamError);
    await expect(as(network.brandId, network.ownerId, (tx, a) => invite(tx, network.brandId, { fullName: "Co owner", email: "co@network.test", mobile: "0123450007", mobileCallingCode: "60", roles: [{ role: "owner", scopeType: "brand" }] }, a)))
      .rejects.toThrow(/can't be given/);
  });
});

describe("working with people", () => {
  it("leads skip people who are not available; removing someone hands their leads on and ends their access", async () => {
    const a = await join(network.brandId, network.ownerId, "sales-a@network.test", [{ role: "sales", scopeType: "brand" }]);
    const b = await join(network.brandId, network.ownerId, "sales-b@network.test", [{ role: "sales", scopeType: "brand" }]);
    const ownerAct = { type: "user" as const, id: network.ownerId };
    const src = await as(network.brandId, network.ownerId, (tx) => addSource(tx, network.brandId, { key: "web", name: "Web", kind: "form", pipelineKey: "leads" }, ownerAct));
    // Only B is available, and earlier test members (sales1) are switched off too.
    await as(network.brandId, network.ownerId, async (tx, acc) => {
      for (const m of await listTeam(tx, network.brandId)) if (m.membership_id !== b.membershipId && !m.is_owner) await updateMember(tx, network.brandId, m.membership_id, { availableForLeads: false }, acc);
    });
    const owners = new Set<string>();
    for (const n of [1, 2, 3]) {
      const r = await as(network.brandId, network.ownerId, (tx) => intakeLead(tx, network.brandId, { sourceId: src, phone: `01900000${n}0` }, { type: "system" }));
      owners.add((await as(network.brandId, network.ownerId, (tx) => tx.query<{ o: string }>("SELECT owner_membership_id AS o FROM leads WHERE id = $1", [r.leadId])))[0]!.o);
    }
    expect([...owners]).toEqual([b.membershipId]);

    await as(network.brandId, network.ownerId, (tx, acc) => updateMember(tx, network.brandId, a.membershipId, { availableForLeads: true }, acc));
    const moved = await as(network.brandId, network.ownerId, (tx, acc) => removeMember(tx, network.brandId, b.membershipId, acc));
    expect(moved.leadsMoved).toBe(3);
    const after = await as(network.brandId, network.ownerId, (tx) => tx.query<{ o: string }>("SELECT DISTINCT owner_membership_id AS o FROM leads WHERE source_id = $1", [src]));
    expect(after.map((x) => x.o)).toEqual([a.membershipId]);
    expect(await withBrand(db, { brandId: network.brandId, userId: b.user.id }, (tx) => loadAccess(tx, network.brandId, b.user.id, TODAY))).toBeNull();
  });

  it("an end date in the past ends access; the owner can't be changed or removed; people can't change their own roles", async () => {
    const temp = await join(network.brandId, network.ownerId, "temp@network.test", [{ role: "viewer", scopeType: "brand" }], { endsOn: "2026-12-31" });
    expect(await withBrand(db, { brandId: network.brandId, userId: temp.user.id }, (tx) => loadAccess(tx, network.brandId, temp.user.id, "2027-01-01"))).toBeNull();
    expect(await withBrand(db, { brandId: network.brandId, userId: temp.user.id }, (tx) => loadAccess(tx, network.brandId, temp.user.id, TODAY))).not.toBeNull();
    await expect(as(network.brandId, network.ownerId, (tx, acc) => removeMember(tx, network.brandId, network.membershipId, acc))).rejects.toThrow(/owner can't be removed/);
    const admin = await join(network.brandId, network.ownerId, "admin2@network.test", [{ role: "admin", scopeType: "brand" }]);
    await expect(as(network.brandId, admin.user.id, (tx, acc) => setRoles(tx, network.brandId, network.membershipId, [{ role: "viewer", scopeType: "brand" }], null, acc))).rejects.toThrow(/owner's access/);
    await expect(as(network.brandId, admin.user.id, (tx, acc) => setRoles(tx, network.brandId, admin.membershipId, [{ role: "manager", scopeType: "brand" }], null, acc))).rejects.toThrow(/your own roles/);
    await expect(as(network.brandId, admin.user.id, (tx, acc) => updateMember(tx, network.brandId, admin.membershipId, { canSeePrices: true }, acc))).rejects.toThrow(/Ask a manager/);
  });
});

describe("role names and custom roles", () => {
  it("renaming needs Business; custom roles need Network; unknown or sensitive permissions are checked", async () => {
    await expect(as(starter.brandId, starter.ownerId, (tx, a) => renameRole(tx, starter.brandId, "sales", "Business Consultant", a))).rejects.toThrow(/Business package/);
    await as(network.brandId, network.ownerId, (tx, a) => renameRole(tx, network.brandId, "sales", "Business Consultant", a));
    const roles = await as(network.brandId, network.ownerId, (tx) => listRoles(tx, network.brandId));
    expect(roles.map((r) => r.name)).toEqual(["Owner", "Manager", "Admin", "Business Consultant", "Marketing", "Branch owner", "Branch manager", "Viewer"]);

    await expect(as(starter.brandId, starter.ownerId, (tx, a) => saveCustomRole(tx, starter.brandId, { name: "Telemarketer", permissions: ["leads.view_own"] }, a))).rejects.toThrow(/Network package/);
    await expect(as(network.brandId, network.ownerId, (tx, a) => saveCustomRole(tx, network.brandId, { name: "Bad", permissions: ["leads.delete_everything"] }, a))).rejects.toThrow(/Unknown permission/);
    const id = await as(network.brandId, network.ownerId, (tx, a) => saveCustomRole(tx, network.brandId, { name: "Telemarketer", description: "First calls", permissions: ["leads.view_own", "leads.edit"] }, a));
    const t = await join(network.brandId, network.ownerId, "tele@network.test", [{ role: id, scopeType: "brand" }]);
    const acc = await withBrand(db, { brandId: network.brandId, userId: t.user.id }, (tx) => loadAccess(tx, network.brandId, t.user.id, TODAY));
    expect(can(acc!, "leads.edit")).toBe(true);
    expect(can(acc!, "messages.send")).toBe(false);
    // Another brand can't use or even see it.
    const starterRoles = await as(starter.brandId, starter.ownerId, (tx) => listRoles(tx, starter.brandId));
    expect(starterRoles.find((r) => r.id === id)).toBeUndefined();
  });
});
