import { notFound } from "next/navigation";
import { listBrands, listPackages, numbersForConsole, listWebAddresses, withMaster, BRANCH_TYPES } from "@rakancode/core";
import { database } from "@/lib/db";
import { appEnv } from "@/lib/env";
import { requireMaster } from "@/lib/master";
import { PackageForm, StatusForm, SupportVisit, WhatsAppNumbers, WebAddresses, MailFrom, PlatformBranches } from "./BrandForms";

function summary(limits: Record<string, number | string | null>): string {
  const n = (k: string, word: string) => (limits[k] === null || limits[k] === undefined ? `unlimited ${word}` : `${limits[k]} ${word}`);
  return [n("users", "people"), n("pipelines", "pipelines"), n("branches", "branches"), n("countries", "countries")].join(" · ");
}

export default async function PlatformBrand({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = await requireMaster();
  const db = database();
  const [brands, packages] = await Promise.all([listBrands(db, c.user.id), listPackages(db, c.user.id)]);
  const b = brands.find((x) => x.id === id);
  if (!b) notFound();
  const wa = await numbersForConsole(db, c.user.id, b.id);
  const hosts = (await listWebAddresses(db, c.user.id, b.id)).map((w) => w.host);
  const branches = (await withMaster(db, c.user.id, (tx) => tx.query<{ id: string; name: string; type: string; status: string; suspended_by: string | null; people: number; open_leads: number }>(
    `SELECT u.id, u.name, u.type, u.status, u.suspended_by,
            (SELECT count(DISTINCT membership_id)::int FROM role_assignments a WHERE a.brand_id = u.brand_id AND a.scope_type = 'unit' AND a.scope_id = u.id::text AND a.ended_at IS NULL) AS people,
            (SELECT count(*)::int FROM leads l WHERE l.brand_id = u.brand_id AND l.unit_id = u.id AND l.outcome = 'open') AS open_leads
       FROM units u WHERE u.brand_id = $1 ORDER BY u.type = 'hq' DESC, u.name`, [b.id]))).map((u) => ({ ...u, type_label: BRANCH_TYPES[u.type] ?? u.type }));
  const mailFrom = (await withMaster(db, c.user.id, (tx) => tx.query<{ mail_from: string | null }>("SELECT mail_from FROM brands WHERE id = $1", [b.id])))[0]?.mail_from ?? null;
  const mailAllowed = !!mailFrom && (appEnv().MAIL_FROM_ALLOWED ?? "").split(",").map((a) => a.trim().toLowerCase()).includes(mailFrom);
  const included = packages.find((p) => p.id === b.package_id)?.features.includes("own_web_address") ?? false;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 820 }}>
      <a href="/platform" className="muted" style={{ textDecoration: "none" }}>← All brands</a>
      <div>
        <h1 style={{ margin: 0, fontSize: 22 }}>{b.name}</h1>
        <p className="muted" style={{ margin: "4px 0 0" }}>{b.package_name} · owner {b.owner_name ?? "none"} ({b.owner_email ?? "—"}) · {b.countries.join(", ")} · since {new Date(b.created_at).toLocaleDateString("en-MY", { timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short", year: "numeric" })}</p>
      </div>
      <PackageForm brandId={b.id} current={b.package_id} packages={packages.map((p) => ({ id: p.id, name: p.name, summary: summary(p.limits) }))} />
      <StatusForm brandId={b.id} current={b.status} />
      <PlatformBranches brandId={b.id} branches={branches} />
      <WebAddresses brandId={b.id} hosts={hosts} included={included} />
      <MailFrom brandId={b.id} current={mailFrom} allowed={mailAllowed} />
      <WhatsAppNumbers brandId={b.id} numbers={wa.numbers} pipelines={wa.pipelines} />
      <SupportVisit brandId={b.id} brandName={b.name} />
    </div>
  );
}
