// Every minute (worker.ts): Mika's first contact with new form leads, its reminders and KIV (decision 0013).
// Locally (ENVIRONMENT=local) it can be started by hand.
import { dueFollowups, runFollowup } from "@rakancode/core";
import { database } from "@/lib/db";
import { appEnv } from "@/lib/env";
import { cronCall } from "@/lib/cron";
import { mikaAi } from "@/lib/ai";
import { sender } from "@/lib/autopilot";

export async function POST(req: Request): Promise<Response> {
  if (!cronCall(req) && appEnv().ENVIRONMENT !== "local") return new Response("Not found", { status: 404 });
  const due = await dueFollowups(database());
  const ai = mikaAi();
  const done: Record<string, number> = {};
  for (const d of due) {
    try {
      const r = await runFollowup(database(), ai, sender(d.brandId), d.brandId, d.id);
      done[r.status] = (done[r.status] ?? 0) + 1;
      if (r.status === "retry" || r.status === "failed") console.warn("first contact", r.status, r.reason);
    } catch (e) {
      console.error("first contact error", d.id, e instanceof Error ? e.message : String(e));
    }
  }
  return Response.json({ due: due.length, ...done });
}
