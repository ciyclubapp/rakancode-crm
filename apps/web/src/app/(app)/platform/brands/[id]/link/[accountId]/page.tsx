// Linking a WhatsApp number by QR (decision 0009): Master Admin only. Start linking with a reason, then
// scan the QR (or type the 8-character code) on that number's phone. The page follows the gateway.
import { notFound } from "next/navigation";
import { linkedNumberForConsole, withMaster } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireMaster } from "@/lib/master";
import { LinkPanel } from "@/components/LinkPanel";
import { startLinkAction, linkStatusAction, unlinkAction } from "../../../../actions";

export default async function LinkNumber({ params }: { params: Promise<{ id: string; accountId: string }> }) {
  const { id, accountId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id) || !/^[0-9a-f-]{36}$/.test(accountId)) notFound();
  const c = await requireMaster();
  const db = database();
  const row = await linkedNumberForConsole(db, c.user.id, id, accountId);
  if (!row) notFound();
  const brand = (await withMaster(db, c.user.id, (tx) => tx.query<{ name: string }>("SELECT name FROM brands WHERE id = $1", [id])))[0];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 720 }}>
      <a href={`/platform/brands/${id}`} className="muted">← {brand?.name ?? "Brand"}</a>
      <div>
        <h1 style={{ margin: 0, fontSize: 22 }}>Link +{row.phone}</h1>
        <p className="muted" style={{ margin: "4px 0 0" }}>{row.display_name} · {brand?.name} · linked by QR (unofficial method)</p>
      </div>
      <LinkPanel phone={row.phone} initialState={row.link_state ?? "unlinked"} initialDetail={row.link_detail} needReason
        startAction={startLinkAction.bind(null, id, accountId)} statusAction={linkStatusAction.bind(null, id, accountId)} unlinkAction={unlinkAction.bind(null, id, accountId)} />
    </div>
  );
}
