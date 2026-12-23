// Lead colours (decision 0014). One of six statuses for every lead, worked out from what happened, never set by hand:
//   late   red        new or waiting for us longer than the brand's limit, or no follow-up for 3 working days
//   act    yellow     the lead wrote last, or a hand-off is waiting for a person
//   new    blue       nobody (Mika included) has contacted them yet
//   active green      the team or Mika was last to follow up
//   win    turquoise  won
//   lost   black      lost
// Time only counts in the brand's working hours, on its working days, outside its holidays.
// A tag says who has it: "mika" (Mika is answering), "over" (Mika handed it over), "kiv" (no answer to her reminders).
import type { Tx } from "./db";
import type { AccessContext } from "./access";
import { can } from "./access";
import { audit } from "./audit";

export type LeadColour = "late" | "act" | "new" | "active" | "win" | "lost";
export type LeadTag = "mika" | "over" | "kiv" | null;
/** Most urgent first: the order of every list. */
export const LEAD_COLOUR_ORDER: LeadColour[] = ["late", "act", "new", "active", "win", "lost"];
const FOLLOW_UP_DAYS = 3;

export interface LeadClock {
  lateHours: number; workStart: number; workEnd: number; workDays: number[]; timeZone: string;
  holidays: { day: string; name: string }[];
}

// ---------- working time ----------

const formats = new Map<string, Intl.DateTimeFormat>();
function local(ms: number, timeZone: string): { y: number; m: number; d: number; min: number } {
  let f = formats.get(timeZone);
  if (!f) formats.set(timeZone, f = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }));
  const p: Record<string, number> = {};
  for (const x of f.formatToParts(ms)) if (x.type !== "literal") p[x.type] = Number(x.value);
  return { y: p.year!, m: p.month!, d: p.day!, min: p.hour! * 60 + p.minute! };
}
/** The instant of a wall-clock time in a time zone. */
function instant(y: number, m: number, d: number, min: number, timeZone: string): number {
  const wall = Date.UTC(y, m - 1, d, 0, min);
  let t = wall;
  for (let i = 0; i < 2; i++) { const l = local(t, timeZone); t += wall - Date.UTC(l.y, l.m - 1, l.d, 0, l.min); }
  return t;
}

/** When this much working time has passed since a moment; null if the clock has no working time within a year. */
export function afterWorkingMinutes(from: Date, minutes: number, c: LeadClock): Date | null {
  const s = local(from.getTime(), c.timeZone);
  const off = new Set(c.holidays.map((h) => h.day));
  let left = minutes * 60_000;
  for (let i = 0; i < 366; i++) {
    const day = new Date(Date.UTC(s.y, s.m - 1, s.d + i));
    if (!c.workDays.includes(day.getUTCDay()) || off.has(day.toISOString().slice(0, 10))) continue;
    const at = (min: number) => instant(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), min, c.timeZone);
    const start = Math.max(from.getTime(), at(c.workStart)), end = at(c.workEnd);
    if (start >= end) continue;
    if (left <= end - start) return new Date(start + left);
    left -= end - start;
  }
  return null;
}

/** "3:00 pm", "10:00 am tomorrow", "Monday 10:00 am", "14 Dec". */
export function whenLabel(at: Date, now: Date, timeZone: string): string {
  const a = local(at.getTime(), timeZone), n = local(now.getTime(), timeZone);
  const h = Math.floor(a.min / 60);
  const time = `${h % 12 || 12}:${String(a.min % 60).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
  const days = Math.round((Date.UTC(a.y, a.m - 1, a.d) - Date.UTC(n.y, n.m - 1, n.d)) / 86_400_000);
  if (days === 0) return time;
  if (days === 1) return `${time} tomorrow`;
  if (days === -1) return `yesterday ${time}`;
  const name = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone }).format(at);
  if (Math.abs(days) < 7) return `${name({ weekday: "long" })} ${time}`;
  return name({ day: "numeric", month: "short", ...(a.y !== n.y ? { year: "numeric" as const } : {}) });
}

// ---------- the rules ----------

export interface ColourFacts {
  outcome: string; createdAt: Date; kiv: boolean; closedAt: Date | null;
  /** Oldest message from the lead that nobody has answered. */
  waitingSince: Date | null;
  /** Last time a person followed up: a message, a note they wrote, or a stage they moved. */
  teamAt: Date | null;
  mikaAt: Date | null;
  /** A hand-off still open; `mika` when Mika made it. */
  handoffAt: Date | null; handoffByMika: boolean;
  /** Mika would answer (or remind) this lead by herself right now. */
  mikaOn: boolean;
}
export interface LeadStatus { colour: LeadColour; tag: LeadTag; why: string }

export function leadStatus(f: ColourFacts, c: LeadClock, now: Date): LeadStatus {
  const when = (d: Date) => whenLabel(d, now, c.timeZone);
  if (f.outcome === "won") return { colour: "win", tag: null, why: f.closedAt ? `Won ${when(f.closedAt)}` : "Won" };
  if (f.outcome === "lost") return { colour: "lost", tag: null, why: f.closedAt ? `Closed ${when(f.closedAt)}` : "Closed" };

  const waiting = (start: Date, colour: "act" | "new", tag: LeadTag, what: string, todo: string): LeadStatus => {
    const due = afterWorkingMinutes(start, c.lateHours * 60, c);
    if (due && due < now) return { colour: "late", tag, why: `${what} ${when(start)}, late since ${when(due)}` };
    return { colour, tag, why: due ? `${what} ${when(start)}, ${todo} by ${when(due)}` : `${what} ${when(start)}` };
  };
  if (f.handoffAt && (!f.teamAt || f.teamAt < f.handoffAt)) {
    return f.handoffByMika ? waiting(f.handoffAt, "act", "over", "Mika handed over", "reply") : waiting(f.handoffAt, "act", null, "Handed over", "reply");
  }
  if (f.waitingSince) return waiting(f.waitingSince, "act", null, "Wrote", "reply");
  const last = f.teamAt && f.mikaAt ? (f.teamAt > f.mikaAt ? f.teamAt : f.mikaAt) : f.teamAt ?? f.mikaAt;
  if (!last) return waiting(f.createdAt, "new", null, "Arrived", "contact");

  if (f.kiv) return { colour: "active", tag: "kiv", why: "No answer after Mika's reminders" };
  const byMika = last === f.mikaAt;
  const quiet = afterWorkingMinutes(last, FOLLOW_UP_DAYS * (c.workEnd - c.workStart), c);
  if (quiet && quiet < now) return { colour: "late", tag: null, why: `No follow-up since ${when(last)}` };
  return { colour: "active", tag: byMika && f.mikaOn ? "mika" : null, why: `${byMika ? "Mika replied" : "Team followed up"} ${when(last)}` };
}

// ---------- from the database ----------

const date = (v: unknown): Date | null => (v ? new Date(v as string) : null);

/** The status of each of these leads. The caller has already limited them to what the person may see. */
export async function leadStatuses(tx: Tx, brandId: string, leadIds: string[], now = new Date()): Promise<Map<string, LeadStatus>> {
  const out = new Map<string, LeadStatus>();
  if (!leadIds.length) return out;
  const clock = await getLeadClock(tx, brandId);
  const rows = await tx.query<Record<string, unknown>>(
    `SELECT l.id, l.outcome, l.created_at, l.kiv_at, coalesce(e.stage_at, l.updated_at) AS closed_at, w.waiting_since, t.team_at, m.mika_at, h.at AS handoff_at, h.by_mika,
            (coalesce(m.answers, false) OR EXISTS (SELECT 1 FROM lead_followups fu WHERE fu.brand_id = $1 AND fu.lead_id = l.id AND fu.status = 'active')) AS mika_on
       FROM leads l
       LEFT JOIN LATERAL (
         SELECT max(x.created_at) FILTER (WHERE x.direction = 'out' AND x.status <> 'failed' AND x.mika_draft = 'autopilot') AS mika_at,
                max(x.created_at) FILTER (WHERE x.direction = 'out' AND x.status <> 'failed' AND x.mika_draft IS DISTINCT FROM 'autopilot') AS human_at,
                bool_or(c.mika_mode = 'on' OR (c.mika_mode IS NULL AND a.mika_autopilot)) AS answers
           FROM conversations c JOIN channel_accounts a ON a.id = c.channel_account_id LEFT JOIN messages x ON x.brand_id = $1 AND x.conversation_id = c.id
          WHERE c.brand_id = $1 AND c.lead_id = l.id) m ON true
       LEFT JOIN LATERAL (
         -- Notes the CRM writes itself ("… gave this lead to …") are not a follow-up.
         SELECT max(ev.at) FILTER (WHERE ev.actor_type = 'user' AND (ev.kind = 'stage' OR (ev.kind = 'note' AND ev.data->>'auto' IS NULL
                  AND ev.data->>'text' NOT LIKE '%gave this lead to%' AND ev.data->>'text' NOT LIKE 'Handed to %' AND ev.data->>'text' NOT LIKE 'Moved from %'))) AS work_at,
                max(ev.at) FILTER (WHERE ev.kind = 'stage') AS stage_at
           FROM lead_events ev WHERE ev.brand_id = $1 AND ev.lead_id = l.id) e ON true
       LEFT JOIN LATERAL (SELECT greatest(m.human_at, e.work_at) AS team_at) t ON true
       LEFT JOIN LATERAL (
         SELECT min(x.created_at) AS waiting_since FROM conversations c JOIN messages x ON x.brand_id = $1 AND x.conversation_id = c.id
          WHERE c.brand_id = $1 AND c.lead_id = l.id AND x.direction = 'in' AND x.created_at > coalesce(greatest(t.team_at, m.mika_at), '-infinity')) w ON true
       LEFT JOIN LATERAL (
         SELECT hh.created_at AS at, (hh.kind = 'mika' AND hh.handed_by IS NULL) AS by_mika FROM handoffs hh
          WHERE hh.brand_id = $1 AND hh.lead_id = l.id AND hh.status IN ('waiting', 'taken') ORDER BY hh.created_at DESC LIMIT 1) h ON true
      WHERE l.brand_id = $1 AND l.id = ANY($2::uuid[])`, [brandId, leadIds]);
  for (const r of rows) {
    out.set(r.id as string, leadStatus({
      outcome: r.outcome as string, createdAt: new Date(r.created_at as string), kiv: !!r.kiv_at, closedAt: date(r.closed_at),
      waitingSince: date(r.waiting_since), teamAt: date(r.team_at), mikaAt: date(r.mika_at), handoffAt: date(r.handoff_at), handoffByMika: !!r.by_mika, mikaOn: !!r.mika_on,
    }, clock, now));
  }
  return out;
}

// ---------- settings ----------

export class LeadClockError extends Error {}

export async function getLeadClock(tx: Tx, brandId: string): Promise<LeadClock> {
  const b = (await tx.query<{ late: number; s: number; e: number; days: number[]; tz: string }>(
    "SELECT lead_late_hours AS late, work_start AS s, work_end AS e, to_json(work_days) AS days, time_zone AS tz FROM brands WHERE id = $1", [brandId]))[0];
  if (!b) throw new LeadClockError("Unknown brand.");
  const holidays = await tx.query<{ day: string; name: string }>("SELECT day::text AS day, name FROM brand_holidays WHERE brand_id = $1 ORDER BY day", [brandId]);
  return { lateHours: b.late, workStart: b.s, workEnd: b.e, workDays: b.days, timeZone: b.tz, holidays };
}

export type LeadClockInput = Omit<LeadClock, "timeZone">;

export async function saveLeadClock(tx: Tx, access: AccessContext, input: LeadClockInput): Promise<void> {
  if (!can(access, "settings.manage")) throw new LeadClockError("You can't change brand settings.");
  const int = (n: unknown, lo: number, hi: number) => Number.isInteger(n) && (n as number) >= lo && (n as number) <= hi;
  if (!int(input.lateHours, 1, 72)) throw new LeadClockError("Late after: choose 1 to 72 working hours.");
  if (!int(input.workStart, 0, 1439) || !int(input.workEnd, 1, 1440) || input.workStart >= input.workEnd) throw new LeadClockError("Work must end after it starts.");
  const days = [...new Set(input.workDays)].sort();
  if (!days.length || !days.every((d) => int(d, 0, 6))) throw new LeadClockError("Choose at least one working day.");
  if (input.holidays.length > 200) throw new LeadClockError("That's too many holidays.");
  const holidays = new Map<string, string>();
  for (const h of input.holidays) {
    const name = String(h.name).trim().slice(0, 80);
    const real = /^\d{4}-\d{2}-\d{2}$/.test(h.day) && new Date(`${h.day}T00:00:00Z`).toJSON()?.slice(0, 10) === h.day;
    if (!name || !real) throw new LeadClockError("Give every holiday a date and a name.");
    if (holidays.has(h.day)) throw new LeadClockError(`There are two holidays on ${h.day}.`);
    holidays.set(h.day, name);
  }
  const old = await getLeadClock(tx, access.brandId);
  await tx.query("UPDATE brands SET lead_late_hours = $2, work_start = $3, work_end = $4, work_days = ARRAY(SELECT jsonb_array_elements_text($5::text::jsonb)::smallint) WHERE id = $1",
    [access.brandId, input.lateHours, input.workStart, input.workEnd, JSON.stringify(days)]);
  await tx.query("DELETE FROM brand_holidays WHERE brand_id = $1", [access.brandId]);
  for (const [day, name] of holidays) await tx.query("INSERT INTO brand_holidays (brand_id, day, name) VALUES ($1, $2::date, $3)", [access.brandId, day, name]);
  await audit(tx, access.brandId, { type: "user", id: access.userId }, { entity: "brand", entityId: access.brandId, action: "lead_colours", oldValue: old, newValue: { ...input, workDays: days } });
}
