// What the linking page shows: the gateway's state, and the QR drawn as SVG while a scan is expected.
import QRCode from "qrcode";

export interface LinkStatus { ok: boolean; message?: string; state?: string; detail?: string; qrSvg?: string; pairCode?: string; jid?: string }

export async function statusFrom(view: { state: string; qr?: string; pair_code?: string; detail?: string; jid?: string } | null): Promise<LinkStatus> {
  if (!view) return { ok: true, state: "unlinked" };
  return {
    ok: true, state: view.state, detail: view.detail, jid: view.jid, pairCode: view.pair_code,
    qrSvg: view.qr ? await QRCode.toString(view.qr, { type: "svg", margin: 1, errorCorrectionLevel: "M" }) : undefined,
  };
}
