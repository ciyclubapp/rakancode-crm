export function PlatformNav({ current }: { current: "brands" | "packages" | "visits" }) {
  const item = (key: typeof current, href: string, label: string) => (
    <a href={href} aria-current={current === key ? "page" : undefined} className="btn"
      style={current === key ? { background: "var(--active)", color: "var(--active-ink)", fontWeight: 600 } : undefined}>{label}</a>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div>
        <div className="muted" style={{ fontSize: 13 }}>Rakancode platform · Master Admin</div>
        <h1 style={{ margin: 0, fontSize: 24 }}>Platform console</h1>
      </div>
      <nav style={{ display: "flex", gap: 8, flexWrap: "wrap" }} aria-label="Platform">
        {item("brands", "/platform", "Brands")}{item("packages", "/platform/packages", "Packages")}{item("visits", "/platform/visits", "Visit log")}
      </nav>
    </div>
  );
}
