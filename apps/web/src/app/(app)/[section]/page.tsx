// Menus whose screens arrive in later phases.
import { notFound } from "next/navigation";

const COMING: Record<string, [string, string]> = {
  inbox: ["Inbox", "Messages from WhatsApp, Messenger, Instagram, LINE, Telegram, SMS, TikTok and email, in one place. Arrives with messaging (phase 3)."],
  deals: ["Deals", "Each deal's closing plan, worked with Mika. Arrives with Mika (phase 4)."],
  handoffs: ["Hand-offs", "The timer on every lead handed to a branch. Arrives with network features (phase 5)."],
  league: ["Branch league", "How branches compare on speed and results. Arrives with network features (phase 5)."],
  newsroom: ["Mika's newsroom", "Verified news and reels Mika may share, each with its proof link. Arrives with Mika (phase 4)."],
  sequences: ["Follow-ups", "Automatic follow-up messages. Arrives with messaging (phase 3)."],
  reports: ["Reports", "Leads by source, stage and person. Arrives after lead intake."],
  team: ["Team & roles", "Invite people, give roles, set end dates. Arrives next."],
};

export default async function Coming({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  const c = COMING[section];
  if (!c) notFound();
  return (
    <div className="card" style={{ maxWidth: 640 }}>
      <h1 style={{ marginTop: 0, fontSize: 22 }}>{c[0]}</h1>
      <p className="muted" style={{ marginBottom: 0 }}>{c[1]}</p>
    </div>
  );
}
