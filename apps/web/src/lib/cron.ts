// A call from this Worker's own cron trigger (worker.ts), proven by a one-off token kept in memory there.
export function cronCall(req: Request): boolean {
  const t = req.headers.get("x-rc-cron");
  const tokens = (globalThis as { __rcCronTokens?: Set<string> }).__rcCronTokens;
  return !!t && !!tokens?.has(t);
}
