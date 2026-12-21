"use client";
// The left menu (open or icons only), brand switcher, theme choice and profile; a tab bar on phones.
import { useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import type { MenuKey } from "@rakancode/core";
import { signOut } from "@/app/actions";
import { ThemePicker } from "./ThemePicker";
import { BrandMark, BrandInitial } from "./BrandMark";

const ITEMS: { key: MenuKey; href: string; label: string; d: string }[] = [
  { key: "desk", href: "/desk", label: "Mika's Desk", d: "M3 11l9-7 9 7v9H3z" },
  { key: "inbox", href: "/inbox", label: "Inbox", d: "M4 4h16v12H8l-4 4z" },
  { key: "leads", href: "/leads", label: "Leads", d: "M16 20c0-3-2-5-6-5s-6 2-6 5M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8" },
  { key: "deals", href: "/deals", label: "Deals", d: "M3 17l6-6 4 4 8-8M15 7h6v6" },
  { key: "sources", href: "/sources", label: "Lead sources", d: "M3 5h18l-7 8v6l-4-2v-4z" },
  { key: "handoffs", href: "/handoffs", label: "Hand-offs", d: "M12 7v5l3 3M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0" },
  { key: "insights", href: "/insights", label: "Mika Insights", d: "M4 20V10M10 20V4M16 20v-7M21 4l-3 3M18 2v2M21 7h-2" },
  { key: "newsroom", href: "/newsroom", label: "Mika's newsroom", d: "M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M8 9h5M8 13h5" },
  { key: "league", href: "/league", label: "Branch league", d: "M6 20V10M12 20V4M18 20v-7" },
  { key: "reports", href: "/reports", label: "Reports", d: "M12 3v9h9M21 12a9 9 0 1 1-9-9" },
  { key: "team", href: "/team", label: "Team & roles", d: "M17 20c0-3-2-5-5-5s-5 2-5 5M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8" },
  { key: "settings", href: "/settings", label: "Settings", d: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M12 2v3M12 19v3M2 12h3M19 12h3" },
];

function setCookie(name: string, value: string) {
  document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=lax`;
}

export function Shell(props: {
  children: ReactNode; brandName: string; brandLogo?: string | null; headerStyle?: "both" | "logo" | "name"; nameFont?: string | null;
  /** Starter shows "Powered by Rakancode"; packages with own branding (Business and up) don't. */
  showCredit?: boolean; brands: { id: string; name: string }[]; brandId: string;
  menus: Record<MenuKey, boolean>; userName: string; photo?: string | null; staffId: string | null;
  theme: "light" | "warm" | "dark"; collapsed: boolean; isMaster?: boolean;
  /** Counts shown on menu items (e.g. hand-offs waiting). */
  badges?: Partial<Record<string, number>>;
}) {
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(props.collapsed);
  const items: { key: string; href: string; label: string; d: string }[] = ITEMS.filter((i) => props.menus[i.key]);
  if (props.isMaster) items.push({ key: "platform", href: "/platform", label: "Platform", d: "M3 7l9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4" });

  const toggleMenu = () => { const c = !collapsed; setCollapsed(c); setCookie("rc_menu", c ? "collapsed" : "open"); };
  const pickBrand = (id: string) => { setCookie("rc_brand", id); location.reload(); };

  return (
    <div className="shell" data-menu={collapsed ? "collapsed" : "open"}>
      <nav className="side" aria-label="Main menu">
        {/* The brand's own logo and name (white label); Rakancode is credited quietly at the bottom. */}
        <div style={{ padding: "0 6px", minHeight: 40, display: "flex", alignItems: "center", justifyContent: collapsed ? "center" : "flex-start" }}>
          {collapsed
            ? (props.brandLogo ? <img src={props.brandLogo} alt={props.brandName} width={36} height={36} style={{ borderRadius: 8, objectFit: "contain" }} /> : <BrandInitial name={props.brandName} px={36} />)
            : <BrandMark name={props.brandName} logo={props.brandLogo ?? null} headerStyle={props.headerStyle} font={props.nameFont} />}
        </div>
        {props.brands.length > 1 ? (
          <label className="label field"><span className="muted">Switch brand</span>
            <select value={props.brandId} onChange={(e) => pickBrand(e.target.value)}>
              {props.brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        ) : null}
        <div className="nav" style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {items.map((i) => (
            <a key={i.key} href={i.href} title={i.label} aria-current={path.startsWith(i.href) ? "page" : undefined}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={i.d} /></svg>
              <span className="label">{i.label}</span>
              {props.badges?.[i.key] ? <span className="nav-badge" aria-label={`${props.badges[i.key]} waiting`}>{props.badges[i.key]! > 99 ? "99+" : props.badges[i.key]}</span> : null}
            </a>
          ))}
        </div>
        <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 10 }}>
          {collapsed ? null : <ThemePicker initial={props.theme} />}
          <a href="/profile" title="My profile" style={{ display: "flex", gap: 10, alignItems: "center", padding: "4px 6px", borderRadius: 8, color: "var(--text)", textDecoration: "none" }}>
            {props.photo
              ? <img src={props.photo} alt="" width={36} height={36} style={{ borderRadius: "50%", objectFit: "cover", flex: "none" }} />
              : <span style={{ width: 36, height: 36, borderRadius: "50%", background: "var(--line)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 600, flex: "none" }} aria-hidden="true">{props.userName.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}</span>}
            <span className="label" style={{ fontSize: 13 }}><b style={{ display: "block" }}>{props.userName}</b><span className="muted">{props.staffId ?? "My profile"}</span></span>
          </a>
          <form action={signOut}>
            <button className="btn" type="submit" title="Sign out" aria-label="Sign out" style={{ width: "100%" }}>
              {collapsed ? "⎋" : "Sign out"}
            </button>
          </form>
          <button className="btn" onClick={toggleMenu} aria-label={collapsed ? "Open menu" : "Collapse menu"}>{collapsed ? "›" : "‹ Collapse menu"}</button>
          {collapsed || !props.showCredit ? null : <span className="muted" style={{ fontSize: "0.72rem", textAlign: "center" }}>Powered by Rakancode</span>}
        </div>
      </nav>
      <main className="content">{props.children}</main>
      <nav className="tabs" aria-label="Main menu">
        {items.slice(0, 4).map((i) => <a key={i.key} href={i.href}>{i.label}</a>)}
        <a href="/more">More</a>
      </nav>
    </div>
  );
}
