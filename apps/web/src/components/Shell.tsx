"use client";
// The left menu (open or icons only), brand switcher, theme choice and profile; a tab bar on phones.
import { useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import type { MenuKey } from "@rakancode/core";

const ITEMS: { key: MenuKey; href: string; label: string; d: string }[] = [
  { key: "desk", href: "/desk", label: "Mika's Desk", d: "M3 11l9-7 9 7v9H3z" },
  { key: "inbox", href: "/inbox", label: "Inbox", d: "M4 4h16v12H8l-4 4z" },
  { key: "deals", href: "/deals", label: "Deals", d: "M3 17l6-6 4 4 8-8M15 7h6v6" },
  { key: "leads", href: "/leads", label: "Leads", d: "M16 20c0-3-2-5-6-5s-6 2-6 5M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8" },
  { key: "handoffs", href: "/handoffs", label: "Hand-offs", d: "M12 7v5l3 3M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0" },
  { key: "league", href: "/league", label: "Branch league", d: "M6 20V10M12 20V4M18 20v-7" },
  { key: "newsroom", href: "/newsroom", label: "Mika's newsroom", d: "M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M8 9h5M8 13h5" },
  { key: "reports", href: "/reports", label: "Reports", d: "M12 3v9h9M21 12a9 9 0 1 1-9-9" },
  { key: "team", href: "/team", label: "Team & roles", d: "M17 20c0-3-2-5-5-5s-5 2-5 5M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8" },
  { key: "settings", href: "/settings", label: "Settings", d: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M12 2v3M12 19v3M2 12h3M19 12h3" },
];

function setCookie(name: string, value: string) {
  document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=lax`;
}

export function Shell(props: {
  children: ReactNode; brandName: string; brands: { id: string; name: string }[]; brandId: string;
  menus: Record<MenuKey, boolean>; userName: string; staffId: string | null;
  theme: "light" | "warm" | "dark"; collapsed: boolean;
}) {
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(props.collapsed);
  const [theme, setTheme] = useState(props.theme);
  const items = ITEMS.filter((i) => props.menus[i.key]);

  const pickTheme = (t: "light" | "warm" | "dark") => { setTheme(t); setCookie("rc_theme", t); document.documentElement.dataset.theme = t; };
  const toggleMenu = () => { const c = !collapsed; setCollapsed(c); setCookie("rc_menu", c ? "collapsed" : "open"); };
  const pickBrand = (id: string) => { setCookie("rc_brand", id); location.reload(); };

  return (
    <div className="shell" data-menu={collapsed ? "collapsed" : "open"}>
      <nav className="side" aria-label="Main menu">
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 6px" }}>
          <span style={{ width: 32, height: 32, borderRadius: 8, background: "var(--accent)", color: "var(--accent-ink)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 800, flex: "none" }}>R</span>
          <span className="label" style={{ fontWeight: 800, fontSize: 17 }}>Rakancode</span>
        </div>
        {props.brands.length > 1 ? (
          <label className="label field"><span className="muted">Brand</span>
            <select value={props.brandId} onChange={(e) => pickBrand(e.target.value)}>
              {props.brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        ) : <div className="label" style={{ padding: "0 6px", fontWeight: 600 }}>{props.brandName}</div>}
        <div className="nav" style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {items.map((i) => (
            <a key={i.key} href={i.href} title={i.label} aria-current={path.startsWith(i.href) ? "page" : undefined}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={i.d} /></svg>
              <span className="label">{i.label}</span>
            </a>
          ))}
        </div>
        <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 10 }}>
          <div role="group" aria-label="Colour theme" style={{ display: collapsed ? "none" : "flex", gap: 4, background: "var(--soft)", borderRadius: 10, padding: 4 }}>
            {(["light", "warm", "dark"] as const).map((t) => (
              <button key={t} className="btn" aria-pressed={theme === t} onClick={() => pickTheme(t)}
                style={{ flex: 1, border: 0, background: theme === t ? "var(--panel)" : "transparent", fontWeight: theme === t ? 700 : 500, textTransform: "capitalize" }}>{t}</button>
            ))}
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center", padding: "0 6px" }}>
            <span style={{ width: 36, height: 36, borderRadius: "50%", background: "var(--line)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 600, flex: "none" }} aria-hidden="true">{props.userName.slice(0, 2).toUpperCase()}</span>
            <span className="label" style={{ fontSize: 13 }}><b style={{ display: "block" }}>{props.userName}</b><span className="muted">{props.staffId ?? "No staff ID"}</span></span>
          </div>
          <button className="btn" onClick={toggleMenu} aria-label={collapsed ? "Open menu" : "Collapse menu"}>{collapsed ? "›" : "‹ Collapse menu"}</button>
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
