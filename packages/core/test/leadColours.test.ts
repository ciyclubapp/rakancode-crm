import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { makeDb, closeDbs } from "./db";
import {
  afterWorkingMinutes, leadStatus, leadStatuses, getLeadClock, saveLeadClock, whenLabel, withBrand, createBrand, loadAccess, addSource, intakeLead, addNote,
  type LeadClock, type ColourFacts, type Database,
} from "../src";

// Kuala Lumpur, Mon–Fri 9:30–17:30. Wed 23 Dec 2026; Fri 25 Dec is a holiday.
const clock: LeadClock = { lateHours: 3, workStart: 570, workEnd: 1050, workDays: [1, 2, 3, 4, 5], timeZone: "Asia/Kuala_Lumpur", holidays: [{ day: "2026-12-25", name: "Christmas Day" }] };
const kl = (s: string) => new Date(`${s}:00+08:00`);
const now = kl("2026-12-23T16:00");
const base: ColourFacts = { outcome: "open", createdAt: kl("2026-12-23T15:00"), kiv: false, closedAt: null, waitingSince: null, teamAt: null, mikaAt: null, handoffAt: null, handoffByMika: false, mikaOn: false };
const s = (f: Partial<ColourFacts>, at = now) => leadStatus({ ...base, ...f }, clock, at);

describe("working time", () => {
  const due = (from: string) => afterWorkingMinutes(kl(from), 180, clock)!.toISOString();
  it("counts only working hours", () => {
    expect(due("2026-12-23T14:30")).toBe(kl("2026-12-23T17:30").toISOString());
    expect(due("2026-12-23T15:00")).toBe(kl("2026-12-24T10:00").toISOString());
    expect(due("2026-12-22T23:00")).toBe(kl("2026-12-23T12:30").toISOString());
  });
  it("skips weekends and holidays", () => {
    expect(due("2026-12-19T11:00")).toBe(kl("2026-12-21T12:30").toISOString());
    expect(due("2026-12-24T16:30")).toBe(kl("2026-12-28T11:30").toISOString()); // Thu → (holiday, weekend) → Mon
  });
  it("follows daylight saving elsewhere", () => {
    const uk = { ...clock, timeZone: "Europe/London", holidays: [] };
    expect(afterWorkingMinutes(new Date("2026-03-27T17:00:00Z"), 60, uk)!.toISOString()).toBe("2026-03-30T09:00:00.000Z"); // 10:00 BST
  });
  it("names days plainly", () => {
    expect(whenLabel(kl("2026-12-24T10:00"), now, clock.timeZone)).toBe("10:00 am tomorrow");
    expect(whenLabel(kl("2026-12-21T12:05"), now, clock.timeZone)).toBe("Monday 12:05 pm");
    expect(whenLabel(kl("2026-12-01T10:00"), now, clock.timeZone)).toBe("1 Dec");
  });
});

describe("the six colours", () => {
  it("new, then late", () => {
    expect(s({})).toEqual({ colour: "new", tag: null, why: "Arrived 3:00 pm, contact by 10:00 am tomorrow" });
    expect(s({ createdAt: kl("2026-12-23T10:00") })).toMatchObject({ colour: "late", why: "Arrived 10:00 am, late since 1:00 pm" });
  });
  it("yellow while the lead waits, red when too long", () => {
    expect(s({ mikaAt: kl("2026-12-23T14:00"), waitingSince: kl("2026-12-23T15:30") }).colour).toBe("act");
    expect(s({ teamAt: kl("2026-12-22T14:00"), waitingSince: kl("2026-12-23T11:00") }).colour).toBe("late");
  });
  it("Mika's reply is green with her tag, only while she answers by herself", () => {
    expect(s({ mikaAt: kl("2026-12-23T15:20"), mikaOn: true })).toEqual({ colour: "active", tag: "mika", why: "Mika replied 3:20 pm" });
    expect(s({ mikaAt: kl("2026-12-23T15:20") }).tag).toBeNull();
    expect(s({ mikaAt: kl("2026-12-23T13:00"), teamAt: kl("2026-12-23T15:20"), mikaOn: true })).toMatchObject({ colour: "active", tag: null });
  });
  it("a hand-off stays yellow until a person follows up, even though Mika wrote last", () => {
    const f = { handoffAt: kl("2026-12-23T15:50"), handoffByMika: true, mikaAt: kl("2026-12-23T15:51"), mikaOn: true };
    expect(s(f)).toMatchObject({ colour: "act", tag: "over" });
    expect(s(f, kl("2026-12-24T11:00"))).toMatchObject({ colour: "late", tag: "over" });
    expect(s({ ...f, teamAt: kl("2026-12-23T15:55") })).toMatchObject({ colour: "active", tag: null });
  });
  it("no follow-up for 3 working days is late; KIV never is", () => {
    expect(s({ teamAt: kl("2026-12-18T10:00") }).colour).toBe("late");
    expect(s({ teamAt: kl("2026-12-19T10:00") }).colour).toBe("active"); // the weekend doesn't count
    expect(s({ mikaAt: kl("2026-12-01T10:00"), kiv: true })).toMatchObject({ colour: "active", tag: "kiv" });
  });
  it("won and lost", () => {
    expect(s({ outcome: "won", waitingSince: kl("2026-12-01T10:00") }).colour).toBe("win");
    expect(s({ outcome: "lost" }).colour).toBe("lost");
  });
});

describe("from the database", () => {
  let db: Database;
  let brand: Awaited<ReturnType<typeof createBrand>>;
  afterAll(closeDbs);
  beforeAll(async () => {
    db = await makeDb();
    brand = await createBrand(db, { owner: { email: "owner@colour.test", name: "Owner" }, brand: { name: "Colour Co", slug: "colour-co", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
  }, 180_000);
  const run = <T,>(fn: Parameters<typeof withBrand<T>>[2]) => withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, fn);

  it("a person's own note is a follow-up; one the CRM writes is not", async () => {
    const user = { type: "user" as const, id: brand.ownerId };
    await run(async (tx) => {
      const pipe = (await tx.query<{ key: string }>("SELECT key FROM pipelines WHERE active LIMIT 1"))[0]!.key;
      const source = await addSource(tx, brand.brandId, { key: "f", name: "Form", kind: "form", pipelineKey: pipe }, { type: "system", id: "t" });
      const { leadId } = await intakeLead(tx, brand.brandId, { sourceId: source, name: "A", phone: "60120001111", countryCode: "MY" }, { type: "system", id: "t" });
      const colour = async () => (await leadStatuses(tx, brand.brandId, [leadId])).get(leadId)!.colour;
      expect(await colour()).toBe("new");
      await addNote(tx, brand.brandId, leadId, "Ali gave this lead to Siti.", user, true);
      expect(await colour()).toBe("new");
      await addNote(tx, brand.brandId, leadId, "Called, will visit on Monday", user);
      expect(await colour()).toBe("active");
    });
  });

  it("saves the working hours and holidays, and refuses nonsense", async () => {
    const access = (await run((tx) => loadAccess(tx, brand.brandId, brand.ownerId, "2026-12-23")))!;
    const input = { lateHours: 4, workStart: 540, workEnd: 1080, workDays: [1, 2, 3, 4, 5, 6], holidays: [{ day: "2027-01-01", name: "New Year's Day" }] };
    await run((tx) => saveLeadClock(tx, access, input));
    expect(await run((tx) => getLeadClock(tx, brand.brandId))).toMatchObject(input);
    await expect(run((tx) => saveLeadClock(tx, access, { ...input, workEnd: 500 }))).rejects.toThrow(/end after/);
    await expect(run((tx) => saveLeadClock(tx, access, { ...input, workDays: [] }))).rejects.toThrow(/working day/);
    await expect(run((tx) => saveLeadClock(tx, access, { ...input, holidays: [{ day: "2027-02-31", name: "x" }] }))).rejects.toThrow(/date and a name/);
  });
});
