// Every 5 minutes (worker.ts): numbers linked by QR that have been down for 10+ minutes get one alert per
// outage to the brand's owners and the Master Admins. Locally (ENVIRONMENT=local) it can be started by hand.
import { linkedAlertsDue } from "@rakancode/core";
import { database } from "@/lib/db";
import { appEnv } from "@/lib/env";
import { cronCall } from "@/lib/cron";
import { sendLinkAlerts } from "@/lib/linkAlerts";

export async function POST(req: Request): Promise<Response> {
  if (!cronCall(req) && appEnv().ENVIRONMENT !== "local") return new Response("Not found", { status: 404 });
  const due = await linkedAlertsDue(database());
  if (due.length) await sendLinkAlerts(due);
  return Response.json({ alerts: due.length });
}
