// Menus and features narrow in four steps: package -> brand -> country -> branch (unit).
// A level can only switch off (or back on) what the level above allows.
export const MENUS = {
  desk:        { label: "Mika's Desk",      feature: null },
  inbox:       { label: "Inbox",            feature: "inbox" },
  deals:       { label: "Deals",            feature: null },
  leads:       { label: "Leads",            feature: null },
  handoffs:    { label: "Hand-offs",        feature: "handoff_timer" },
  league:      { label: "Branch league",    feature: "league_table" },
  insights:    { label: "Mika Insights",    feature: "insights" },
  newsroom:    { label: "Mika's newsroom",  feature: "insights" },
  sequences:   { label: "Follow-ups",       feature: "sequences" },
  sources:     { label: "Lead sources",     feature: "forms" },
  reports:     { label: "Reports",          feature: null },
  team:        { label: "Team & roles",     feature: null },
  settings:    { label: "Settings",         feature: null },
} as const;
export type MenuKey = keyof typeof MENUS;

export interface MenuOverrides { brand?: Record<string, boolean>; country?: Record<string, boolean>; unit?: Record<string, boolean> }

export function effectiveMenus(packageFeatures: readonly string[], o: MenuOverrides = {}): Record<MenuKey, boolean> {
  const out = {} as Record<MenuKey, boolean>;
  for (const key of Object.keys(MENUS) as MenuKey[]) {
    const f = MENUS[key].feature;
    let on = f === null || packageFeatures.includes(f);
    for (const level of [o.brand, o.country, o.unit]) {
      if (on && level && level[key] === false) on = false;
    }
    out[key] = on;
  }
  return out;
}
