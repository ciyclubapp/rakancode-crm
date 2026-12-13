// Linking one of the brand's numbers by QR, from the brand's own Settings (decision 0009).
import { notFound } from "next/navigation";
import { withBrand, brandLinkedNumber, ChannelError } from "@rakancode/core";
import { database } from "@/lib/db";
import { requireContext } from "@/lib/context";
import { LinkPanel } from "@/components/LinkPanel";
import { brandStartLinkAction, brandLinkStatusAction, brandUnlinkAction } from "../actions";

export default async function LinkOwnNumber({ params }: { params: Promise<{ accountId: string }> }) {
  const { accountId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(accountId)) notFound();
  const c = await requireContext();
  let row;
  try {
    row = await withBrand(database(), { brandId: c.brand.id, userId: c.user.id }, (tx) => brandLinkedNumber(tx, c.access, accountId, "view"));
  } catch (e) {
    if (e instanceof ChannelError) notFound();
    throw e;
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 720 }}>
      <a href="/settings?open=whatsapp" className="muted">← Settings</a>
      <div>
        <h1 style={{ margin: 0, fontSize: 22 }}>Link +{row.phone}</h1>
        <p className="muted" style={{ margin: "4px 0 0" }}>{row.display_name} · linked by QR (unofficial method; WhatsApp may restrict numbers used this way)</p>
      </div>
      <LinkPanel phone={row.phone} initialState={row.link_state ?? "unlinked"} initialDetail={row.link_detail} needReason={false}
        startAction={brandStartLinkAction.bind(null, accountId)} statusAction={brandLinkStatusAction.bind(null, accountId)} unlinkAction={brandUnlinkAction.bind(null, accountId)} />
    </div>
  );
}
