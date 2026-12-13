// Limits on emails anyone can trigger (password resets): per email address and per network address,
// over the last hour. Stores only hashes.
import type { Tx } from "./db";
import { sha256Hex } from "./leads";

export const RESET_LIMITS = { perEmailPerHour: 3, perIpPerHour: 10 };

/** Records the request and says whether it is within the limits. */
export async function allowEmailRequest(tx: Tx, kind: "password_reset", email: string, ip: string,
  limits = RESET_LIMITS): Promise<boolean> {
  const emailHash = await sha256Hex(`email:${email.trim().toLowerCase()}`);
  const ipHash = await sha256Hex(`ip:${ip}`);
  const r = (await tx.query<{ by_email: number; by_ip: number }>(
    `SELECT (SELECT count(*)::int FROM email_requests WHERE kind = $1 AND email_hash = $2 AND at > now() - interval '1 hour') AS by_email,
            (SELECT count(*)::int FROM email_requests WHERE kind = $1 AND ip_hash = $3 AND at > now() - interval '1 hour') AS by_ip`,
    [kind, emailHash, ipHash]))[0]!;
  if (r.by_email >= limits.perEmailPerHour || r.by_ip >= limits.perIpPerHour) return false;
  await tx.query("INSERT INTO email_requests (kind, email_hash, ip_hash) VALUES ($1, $2, $3)", [kind, emailHash, ipHash]);
  return true;
}
