// Every minute (worker.ts): branch hand-offs whose clock ran out move to the next nearest branch, or back
// to HQ, and the new people are alerted. Locally (ENVIRONMENT=local) it can be started by hand.
import { dueHandoffs, expireHandoff, type HandoffAlert } from "@rakancode/core";
import { database } from "@/lib/db";
import { appEnv } from "@/lib/env";
import { cronCall } from "@/lib/cron";
import { sendHandoffAlerts } from "@/lib/handoffAlerts";

export async function POST(req: Request): Promise<Response> {
  if (!cronCall(req) && appEnv().ENVIRONMENT !== "local") return new Response("Not found", { status: 404 });
  const db = database();
  const due = await dueHandoffs(db);
  const alerts: HandoffAlert[] = [];
  for (const d of due) {
    try {
      const a = await expireHandoff(db, d.brand_id, d.id);
      if (a) alerts.push(a);
    } catch (e) {
      console.error("hand-off timer failed", d.id, e instanceof Error ? e.message : String(e));
    }
  }
  if (alerts.length) await sendHandoffAlerts(alerts);
  return Response.json({ due: due.length, moved: alerts.length });
}
