// Mika's morning brief: what each person should look at today. It is built from the data (no AI call):
// leads waiting for a first contact, chats waiting for a reply, hot leads with Mika's next step, and
// their own leads gone quiet. It is shown on Mika's Desk and emailed at 8:30 in the brand's time zone.
import type { Tx, Database } from "./db";
import { withBrand } from "./db";
import type { AccessContext } from "./access";
import { loadAccess, visibleCountries } from "./access";
import { leadScope } from "./leadQueries";

export interface BriefItem { leadId: string; name: string; detail: string; conversationId?: string | null; since: string }
export interface BriefSection { count: number; items: BriefItem[] }
export interface Brief { waiting: BriefSection; chats: BriefSection; hot: BriefSection; quiet: BriefSection; empty: boolean }

const QUIET_DAYS = 3;
const TOP = 5;

/** This person's brief. "Theirs" means leads they own plus open leads nobody owns yet, among those they may see. */
export async function buildBrief(tx: Tx, access: AccessContext, allCountries: string[]): Promise<Brief> {
  const scope = leadScope(access, allCountries, 3);
  const base = [access.brandId, access.membershipId, ...scope.params];
  const mineOrFree = "(l.owner_membership_id = $2 OR l.owner_membership_id IS NULL)";
  const section = async (sql: string): Promise<BriefSection> => {
    const rows = await tx.query<BriefItem & { total: number }>(sql, base);
    return { count: rows[0]?.total ?? 0, items: rows.map(({ total: _t, ...r }) => r) };
  };

  const waiting = await section(
    `SELECT l.id AS "leadId", coalesce(nullif(l.name, ''), '+' || l.phone, l.email) AS name, s.name || ' · ' || p.name AS detail, l.created_at AS since,
            count(*) OVER ()::int AS total
       FROM leads l JOIN stages s ON s.id = l.stage_id JOIN pipelines p ON p.id = l.pipeline_id
      WHERE l.brand_id = $1 AND l.outcome = 'open' AND ${mineOrFree} AND ${scope.sql}
        AND s.position = (SELECT min(s2.position) FROM stages s2 WHERE s2.pipeline_id = l.pipeline_id)
      ORDER BY l.created_at LIMIT ${TOP}`);
  const chats = await section(
    `SELECT l.id AS "leadId", coalesce(nullif(l.name, ''), c.contact_name, '+' || c.contact_phone) AS name, c.last_preview AS detail, c.id AS "conversationId",
            c.last_inbound_at AS since, count(*) OVER ()::int AS total
       FROM conversations c JOIN leads l ON l.id = c.lead_id
      WHERE c.brand_id = $1 AND l.outcome = 'open' AND ${mineOrFree} AND ${scope.sql}
        AND c.last_inbound_at IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM messages mo WHERE mo.brand_id = c.brand_id AND mo.conversation_id = c.id AND mo.direction = 'out' AND mo.status <> 'failed' AND mo.created_at >= c.last_inbound_at)
      ORDER BY c.last_inbound_at LIMIT ${TOP}`);
  const hot = await section(
    `SELECT l.id AS "leadId", coalesce(nullif(l.name, ''), '+' || l.phone, l.email) AS name, coalesce(nullif(ai.next_step, ''), ai.score_reason) AS detail,
            ai.updated_at AS since, count(*) OVER ()::int AS total
       FROM leads l JOIN lead_ai ai ON ai.brand_id = l.brand_id AND ai.lead_id = l.id
      WHERE l.brand_id = $1 AND l.outcome = 'open' AND ai.score = 'hot' AND ${mineOrFree} AND ${scope.sql}
      ORDER BY l.last_activity_at DESC LIMIT ${TOP}`);
  const quiet = await section(
    `SELECT l.id AS "leadId", coalesce(nullif(l.name, ''), '+' || l.phone, l.email) AS name, s.name AS detail, l.last_activity_at AS since,
            count(*) OVER ()::int AS total
       FROM leads l JOIN stages s ON s.id = l.stage_id
      WHERE l.brand_id = $1 AND l.outcome = 'open' AND l.owner_membership_id = $2 AND ${scope.sql}
        AND l.last_activity_at < now() - interval '${QUIET_DAYS} days'
      ORDER BY l.last_activity_at LIMIT ${TOP}`);
  return { waiting, chats, hot, quiet, empty: !waiting.count && !chats.count && !hot.count && !quiet.count };
}

export interface BriefDelivery { brandId: string; brandName: string; email: string; name: string; day: string; brief: Brief }
export interface BriefRunReport { due: number; sent: number; empty: number; failed: number }

/**
 * The 8:30 run. Asks who is due (8:xx in their brand's time zone, brief on, not yet done today), builds
 * each brief as that person (their own access), claims the day so a second run can't send twice, then
 * hands non-empty briefs to `deliver` (email) outside the transaction.
 */
export async function runMorningBriefs(db: Database, at: Date, deliver: (d: BriefDelivery) => Promise<void>, max = 500): Promise<BriefRunReport> {
  const due = await db.transaction((tx) => tx.query<{ brand_id: string; user_id: string; membership_id: string; local_day: string }>(
    "SELECT brand_id, user_id, membership_id, to_char(local_day, 'YYYY-MM-DD') AS local_day FROM brief_due($1::timestamptz) LIMIT $2", [at.toISOString(), max]));
  const report: BriefRunReport = { due: due.length, sent: 0, empty: 0, failed: 0 };
  for (const d of due) {
    const who = { brandId: d.brand_id, userId: d.user_id };
    const prepared = await withBrand(db, who, async (tx) => {
      const access = await loadAccess(tx, d.brand_id, d.user_id, d.local_day);
      if (!access) return null;
      const all = (await tx.query<{ code: string }>("SELECT code FROM countries WHERE status <> 'closed' ORDER BY code")).map((c) => c.code);
      const brief = await buildBrief(tx, access, visibleCountries(access, all));
      const claimed = await tx.query("INSERT INTO brief_runs (brand_id, membership_id, day, status) VALUES ($1, $2, $3::date, $4) ON CONFLICT DO NOTHING RETURNING 1",
        [d.brand_id, d.membership_id, d.local_day, brief.empty ? "empty" : "sent"]);
      if (!claimed.length) return null;
      const info = (await tx.query<{ email: string; name: string; brand_name: string }>(
        `SELECT u.email, coalesce(m.full_name, u.name) AS name, b.name AS brand_name
           FROM memberships m JOIN users u ON u.id = m.user_id JOIN brands b ON b.id = m.brand_id WHERE m.id = $1`, [d.membership_id]))[0];
      return info ? { brief, info } : null;
    });
    if (!prepared) continue;
    if (prepared.brief.empty) { report.empty++; continue; }
    try {
      await deliver({ brandId: d.brand_id, brandName: prepared.info.brand_name, email: prepared.info.email, name: prepared.info.name, day: d.local_day, brief: prepared.brief });
      report.sent++;
    } catch (e) {
      report.failed++;
      await withBrand(db, who, (tx) => tx.query("UPDATE brief_runs SET status = 'failed', detail = $3 WHERE membership_id = $1 AND day = $2::date",
        [d.membership_id, d.local_day, (e instanceof Error ? e.message : String(e)).slice(0, 300)]));
    }
  }
  return report;
}
