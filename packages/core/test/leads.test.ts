import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { makeDb, closeDbs } from "./db";
import {
  fromPGlite, withBrand, createBrand, addPipeline, addSource, newSourceLink, sourceForToken, intakeLead, moveStage, addNote,
  setLeadField, normalisePhone, MissingFields, IntakeRejected, LimitReached, type Database, type Actor,
} from "../src";

let db: Database;
let ciy: Awaited<ReturnType<typeof createBrand>>;
let small: Awaited<ReturnType<typeof createBrand>>;
let b2bSource: string;
let coachSource: string;
const system: Actor = { type: "system" };

afterAll(closeDbs);

beforeAll(async () => {
  db = await makeDb();
  ciy = await createBrand(db, { owner: { email: "owner@ciyclub.test", name: "Owner" },
    brand: { name: "CIY.Club", slug: "ciyclub", packageId: "global", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
  small = await createBrand(db, { owner: { email: "owner@small.test", name: "Small" },
    brand: { name: "Small Co", slug: "small-co", headCountry: { code: "SG", name: "Singapore", callingCode: "65" } } });
  const owner: Actor = { type: "user", id: ciy.ownerId };
  await withBrand(db, { brandId: ciy.brandId, userId: ciy.ownerId }, async (tx) => {
    for (const t of ["ciyclub_b2b", "ciyclub_b2c", "ciyclub_coach"]) await addPipeline(tx, ciy.brandId, t, owner);
    b2bSource = await addSource(tx, ciy.brandId, { key: "web-business-licensing", name: "business.ciyclub.com.my", kind: "form", pipelineKey: "b2b", site: "business.ciyclub.com.my" }, owner);
    coachSource = await addSource(tx, ciy.brandId, { key: "wix-coach-application", name: "Wix coach application", kind: "form", pipelineKey: "coach", ownerRole: "ops" }, owner);
  });
});

const asCiy = <T,>(fn: Parameters<typeof withBrand<T>>[2]) => withBrand(db, { brandId: ciy.brandId, userId: ciy.ownerId }, fn);

describe("phone numbers", () => {
  it("turns the ways people type a number into digits with the country code", () => {
    expect(normalisePhone("012-345 6789", "60")).toBe("60123456789");
    expect(normalisePhone("+60 12-345 6789", "60")).toBe("60123456789");
    expect(normalisePhone("0060123456789", "60")).toBe("60123456789");
    expect(normalisePhone("60123456789", "60")).toBe("60123456789");
    expect(normalisePhone("123456789", "60")).toBe("60123456789");
    expect(normalisePhone("+65 9123 4567", "60")).toBe("6591234567");
    expect(normalisePhone("abc", "60")).toBeNull();
    expect(normalisePhone("12", "60")).toBeNull();
  });
});

describe("pipelines", () => {
  it("CIY.Club gets its three pipelines from the template, with their stages and fields", async () => {
    const r = await asCiy(async (tx) => ({
      pipelines: (await tx.query<{ key: string }>("SELECT key FROM pipelines ORDER BY position")).map((p) => p.key),
      b2bStages: (await tx.query<{ key: string }>("SELECT s.key FROM stages s JOIN pipelines p ON p.id = s.pipeline_id WHERE p.key = 'b2b' ORDER BY s.position")).map((s) => s.key),
    }));
    expect(r.pipelines).toEqual(["leads", "b2b", "b2c", "coach"]);
    expect(r.b2bStages[0]).toBe("new");
    expect(r.b2bStages).toContain("proposal_sent");
    expect(r.b2bStages.at(-1)).toBe("lost");
  });

  it("Starter allows one pipeline", async () => {
    await expect(withBrand(db, { brandId: small.brandId, userId: small.ownerId },
      (tx) => addPipeline(tx, small.brandId, "ciyclub_b2c", { type: "user", id: small.ownerId }))).rejects.toThrow(LimitReached);
  });
});

describe("secret links", () => {
  it("are shown once, stored only as a hash, and lead to their own brand", async () => {
    const token = await asCiy((tx) => newSourceLink(tx, ciy.brandId, b2bSource, { type: "user", id: ciy.ownerId }));
    expect(token.length).toBeGreaterThan(20);
    const stored = await asCiy((tx) => tx.query<{ link_hash: string; link_hint: string }>("SELECT link_hash, link_hint FROM lead_sources WHERE id = $1", [b2bSource]));
    expect(stored[0]!.link_hash).not.toContain(token);
    expect(stored[0]!.link_hint).toBe(token.slice(-4));
    // Found without being signed in to any brand:
    expect(await withBrand(db, {}, (tx) => sourceForToken(tx, token))).toEqual({ sourceId: b2bSource, brandId: ciy.brandId });
    expect(await withBrand(db, {}, (tx) => sourceForToken(tx, "x".repeat(32)))).toBeNull();
    // A new link replaces the old one.
    await asCiy((tx) => newSourceLink(tx, ciy.brandId, b2bSource, { type: "user", id: ciy.ownerId }));
    expect(await withBrand(db, {}, (tx) => sourceForToken(tx, token))).toBeNull();
  });
});

describe("intake", () => {
  it("creates a lead in the source's pipeline, first stage, with a timeline entry and a change-history row", async () => {
    const r = await asCiy((tx) => intakeLead(tx, ciy.brandId, {
      sourceId: b2bSource, name: "Aisyah", phone: "012-345 6789", email: "Aisyah@Example.com",
      fields: { preferred_location: "Penang", investment_level: "RM 100k", utm_campaign: "oct-2026" },
    }, system));
    expect(r.outcome).toBe("created");
    const lead = await asCiy(async (tx) => (await tx.query<{ phone: string; email: string; stage: string; fields: Record<string, unknown>; owner: string | null }>(
      `SELECT l.phone, l.email, s.key AS stage, l.fields, l.owner_membership_id AS owner FROM leads l JOIN stages s ON s.id = l.stage_id WHERE l.id = $1`, [r.leadId]))[0]!);
    expect(lead.phone).toBe("60123456789");
    expect(lead.email).toBe("aisyah@example.com");
    expect(lead.stage).toBe("new");
    expect(lead.fields).toEqual({ preferred_location: "Penang", investment_level: "RM 100k", extra: { utm_campaign: "oct-2026" } });
    expect(lead.owner).toBe(ciy.membershipId); // nobody has the sales role yet, so the brand owner
    const events = await asCiy((tx) => tx.query<{ kind: string }>("SELECT kind FROM lead_events WHERE lead_id = $1", [r.leadId]));
    expect(events.map((e) => e.kind)).toEqual(["arrived"]);
  });

  it("a repeat enquiry joins the open lead and only fills gaps", async () => {
    const r = await asCiy((tx) => intakeLead(tx, ciy.brandId, {
      sourceId: b2bSource, name: "Aisyah binti Ali", phone: "+60 12 345 6789", fields: { preferred_location: "Johor", start_timeline: "3 months" },
    }, system));
    expect(r.outcome).toBe("merged");
    const rows = await asCiy((tx) => tx.query<{ name: string; fields: Record<string, unknown> }>("SELECT name, fields FROM leads WHERE phone = '60123456789'"));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.name).toBe("Aisyah");                         // kept
    expect(rows[0]!.fields.preferred_location).toBe("Penang");    // kept
    expect(rows[0]!.fields.start_timeline).toBe("3 months");      // gap filled
  });

  it("the same person in another pipeline is a separate lead", async () => {
    const r = await asCiy((tx) => intakeLead(tx, ciy.brandId, { sourceId: coachSource, name: "Aisyah", phone: "0123456789" }, system));
    expect(r.outcome).toBe("created");
  });

  it("goes to someone with the source's role, the least busy first", async () => {
    const owner: Actor = { type: "user", id: ciy.ownerId };
    const people = await asCiy(async (tx) => {
      const ids: string[] = [];
      for (const email of ["ops1@ciyclub.test", "ops2@ciyclub.test"]) {
        const uid = crypto.randomUUID();
        await tx.query("SELECT set_config('app.user_id', $1, true)", [uid]);
        await tx.query("INSERT INTO users (id, email, name) VALUES ($1, $2, $2)", [uid, email]);
        await tx.query("SELECT set_config('app.user_id', $1, true)", [ciy.ownerId]);
        const m = (await tx.query<{ id: string }>("INSERT INTO memberships (brand_id, user_id, home_country) VALUES ($1, $2, 'MY') RETURNING id", [ciy.brandId, uid]))[0]!.id;
        await tx.query("INSERT INTO role_assignments (brand_id, membership_id, role_id, scope_type, scope_id, created_by) VALUES ($1, $2, 'ops', 'country', 'MY', $3)", [ciy.brandId, m, owner.id]);
        ids.push(m);
      }
      return ids;
    });
    const owners: string[] = [];
    for (const n of [1, 2, 3, 4]) {
      const r = await asCiy((tx) => intakeLead(tx, ciy.brandId, { sourceId: coachSource, name: `Coach ${n}`, phone: `01700000${n}0` }, system));
      owners.push((await asCiy((tx) => tx.query<{ o: string }>("SELECT owner_membership_id AS o FROM leads WHERE id = $1", [r.leadId])))[0]!.o);
    }
    expect(owners.filter((o) => o === people[0]).length).toBe(2);
    expect(owners.filter((o) => o === people[1]).length).toBe(2);
  });

  it("refuses a lead with neither phone nor email", async () => {
    await expect(asCiy((tx) => intakeLead(tx, ciy.brandId, { sourceId: b2bSource, name: "No contact" }, system))).rejects.toThrow(IntakeRejected);
  });

  it("another brand cannot put a lead into CIY.Club's source", async () => {
    await expect(withBrand(db, { brandId: small.brandId, userId: small.ownerId },
      (tx) => intakeLead(tx, small.brandId, { sourceId: b2bSource, phone: "91234567" }, system))).rejects.toThrow(IntakeRejected);
  });
});

describe("working a lead", () => {
  it("a stage that needs fields refuses until they are filled; moves are recorded", async () => {
    const actor: Actor = { type: "user", id: ciy.ownerId };
    const { leadId } = await asCiy((tx) => intakeLead(tx, ciy.brandId, { sourceId: b2bSource, name: "Ravi", phone: "0198887777" }, system));
    await asCiy((tx) => moveStage(tx, ciy.brandId, leadId, "contacted", actor));
    await expect(asCiy((tx) => moveStage(tx, ciy.brandId, leadId, "proposal_sent", actor))).rejects.toThrow(MissingFields);
    await asCiy(async (tx) => {
      await setLeadField(tx, ciy.brandId, leadId, "proposal_file", "proposal.pdf", actor);
      await setLeadField(tx, ciy.brandId, leadId, "proposal_amount", 120000, actor);
      await addNote(tx, ciy.brandId, leadId, "Sent after the Penang presentation", actor);
      await moveStage(tx, ciy.brandId, leadId, "proposal_sent", actor);
    });
    await asCiy((tx) => moveStage(tx, ciy.brandId, leadId, "signed", actor));
    const r = await asCiy(async (tx) => ({
      outcome: (await tx.query<{ outcome: string }>("SELECT outcome FROM leads WHERE id = $1", [leadId]))[0]!.outcome,
      kinds: (await tx.query<{ kind: string }>("SELECT kind FROM lead_events WHERE lead_id = $1 ORDER BY id", [leadId])).map((e) => e.kind),
    }));
    expect(r.outcome).toBe("won");
    expect(r.kinds).toEqual(["arrived", "stage", "field", "field", "note", "stage", "stage"]);
    // Once won, the next enquiry from this person starts a new lead.
    const again = await asCiy((tx) => intakeLead(tx, ciy.brandId, { sourceId: b2bSource, phone: "0198887777" }, system));
    expect(again.outcome).toBe("created");
  });

  it("the lead timeline cannot be edited or deleted", async () => {
    await expect(asCiy((tx) => tx.query("UPDATE lead_events SET kind = 'note'"))).rejects.toThrow(/permission denied/);
    await expect(asCiy((tx) => tx.query("DELETE FROM lead_events"))).rejects.toThrow(/permission denied/);
  });

  it("another brand sees none of CIY.Club's leads", async () => {
    const n = await withBrand(db, { brandId: small.brandId, userId: small.ownerId }, (tx) => tx.query<{ n: number }>("SELECT count(*)::int AS n FROM leads"));
    expect(n[0]!.n).toBe(0);
  });
});

describe("form wordings", () => {
  it("the licensing form's own labels land in the right fields", async () => {
    const r = await asCiy((tx) => intakeLead(tx, ciy.brandId, { sourceId: b2bSource, name: "Mei Ling", phone: "0167778888", fields: {
      preferred_city_or_state: "Ipoh, Perak", how_much_are_you_willing_to_invest: "RM 150k", what_is_your_occupation: "Teacher",
      city: "Ipoh", poskod: "30000", how_did_you_hear_about_us: "Facebook",
    } }, system));
    const f = await asCiy(async (tx) => (await tx.query<{ fields: Record<string, unknown> }>("SELECT fields FROM leads WHERE id = $1", [r.leadId]))[0]!.fields);
    expect(f).toEqual({
      preferred_location: "Ipoh, Perak", investment_level: "RM 150k", background: "Teacher", city: "Ipoh", postcode: "30000",
      extra: { how_did_you_hear_about_us: "Facebook" },
    });
  });
});

describe("who sees which leads", () => {
  it("owner sees all; ops in MY sees MY leads only; a sales exec sees only their own", async () => {
    const { listLeads, loadAccess } = await import("../src");
    const ownerActor: Actor = { type: "user", id: ciy.ownerId };
    // A second country, a lead there, and two staff.
    const staff = await asCiy(async (tx) => {
      await tx.query("INSERT INTO countries (brand_id, code, name, calling_code) VALUES ($1, 'SG', 'Singapore', '65')", [ciy.brandId]);
      const mk = async (email: string, role: string, scopeType: string, scopeId: string | null) => {
        const uid = crypto.randomUUID();
        await tx.query("SELECT set_config('app.user_id', $1, true)", [uid]);
        await tx.query("INSERT INTO users (id, email, name) VALUES ($1, $2, $2)", [uid, email]);
        await tx.query("SELECT set_config('app.user_id', $1, true)", [ciy.ownerId]);
        const m = (await tx.query<{ id: string }>("INSERT INTO memberships (brand_id, user_id, home_country) VALUES ($1, $2, 'MY') RETURNING id", [ciy.brandId, uid]))[0]!.id;
        await tx.query("INSERT INTO role_assignments (brand_id, membership_id, role_id, scope_type, scope_id, created_by) VALUES ($1, $2, $3, $4, $5, $6)", [ciy.brandId, m, role, scopeType, scopeId, ownerActor.id]);
        return { uid, m };
      };
      return { ops: await mk("ops-my@ciyclub.test", "ops", "country", "MY"), sales: await mk("sales@ciyclub.test", "sales", "brand", null) };
    });
    await asCiy((tx) => intakeLead(tx, ciy.brandId, { sourceId: b2bSource, name: "Singapore lead", phone: "+65 9111 2222", countryCode: "SG" }, system));
    const salesLead = await asCiy((tx) => intakeLead(tx, ciy.brandId, { sourceId: b2bSource, name: "Sales own", phone: "0112223333" }, system));
    await asCiy((tx) => tx.query("UPDATE leads SET owner_membership_id = $2 WHERE id = $1", [salesLead.leadId, staff.sales.m]));

    const seen = async (uid: string) => withBrand(db, { brandId: ciy.brandId, userId: uid }, async (tx) => {
      const access = (await loadAccess(tx, ciy.brandId, uid, "2026-12-12"))!;
      return (await listLeads(tx, access, ["MY", "SG"], { outcome: "all" })).map((l) => l.name);
    });
    const owner = await seen(ciy.ownerId);
    const ops = await seen(staff.ops.uid);
    const sales = await seen(staff.sales.uid);
    expect(owner).toContain("Singapore lead");
    expect(ops).toContain("Aisyah");
    expect(ops).not.toContain("Singapore lead");
    const owned = await asCiy(async (tx) => (await tx.query<{ name: string }>("SELECT name FROM leads WHERE owner_membership_id = $1", [staff.sales.m])).map((r) => r.name));
    expect(sales.sort()).toEqual(owned.sort());          // exactly what they own
    expect(sales).toContain("Sales own");
    expect(sales).not.toContain("Aisyah");               // someone else's
  });
});
