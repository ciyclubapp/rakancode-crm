// Every minute (worker.ts): Instant Form leads that couldn't be fetched yet, or that waited for their form
// to get a pipeline (decision 0012). Locally (ENVIRONMENT=local) it can be started by hand.
import { dueLeadEvents } from "@rakancode/core";
import { database } from "@/lib/db";
import { appEnv } from "@/lib/env";
import { cronCall } from "@/lib/cron";
import { processLeadEvents } from "@/lib/metaLeads";

export async function POST(req: Request): Promise<Response> {
  if (!cronCall(req) && appEnv().ENVIRONMENT !== "local") return new Response("Not found", { status: 404 });
  const due = await dueLeadEvents(database());
  const made = due.length ? await processLeadEvents(due) : 0;
  return Response.json({ due: due.length, made });
}
