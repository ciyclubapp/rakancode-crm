// The six lead colours and Mika's / KIV tags (decision 0014), as shown on every screen. A symbol goes with each
// colour so nobody has to tell colours apart.
import type { LeadColour, LeadTag } from "@rakancode/core";

export const LEAD_STATUS: Record<LeadColour, { label: string; color: string; ink: string; d: string }> = {
  late: { label: "Late in response", color: "#D92D20", ink: "#FFFFFF", d: "M8 3.5V8l3 2" },
  act: { label: "Require action now", color: "#FFC61A", ink: "#1F1600", d: "M8 3v6M8 12.6v.1" },
  new: { label: "New", color: "#2563EB", ink: "#FFFFFF", d: "M8 3l1.5 3.3 3.5.4-2.6 2.4.7 3.6L8 10.9l-3.1 1.8.7-3.6L3 6.7l3.5-.4z" },
  active: { label: "Actively following up", color: "#15803D", ink: "#FFFFFF", d: "M3.5 8h9M9 4.5 12.5 8 9 11.5" },
  win: { label: "Win", color: "#2DD4CF", ink: "#04302E", d: "M3.5 8.5 6.8 11.7 12.5 5" },
  lost: { label: "Not success", color: "#111111", ink: "#FFFFFF", d: "M4.5 4.5l7 7M11.5 4.5l-7 7" },
};
export const LEAD_COLOURS: LeadColour[] = ["late", "act", "new", "active", "win", "lost"];

/** The round symbol. Pass `named` where no text next to it says what it means. */
export function LeadDot({ colour, size = 24, named }: { colour: LeadColour; size?: number; named?: boolean }) {
  const s = LEAD_STATUS[colour];
  return (
    <span className="ldot" title={named ? s.label : undefined} style={{ width: size, height: size, background: s.color }}>
      <svg width={size * 0.62} height={size * 0.62} viewBox="0 0 16 16" fill="none" stroke={s.ink} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"
        {...(named ? { role: "img", "aria-label": s.label } : { "aria-hidden": true })}><path d={s.d} /></svg>
    </span>
  );
}

export function LeadTagChip({ tag }: { tag: LeadTag }) {
  if (!tag) return null;
  return <span className={`ltag ${tag === "kiv" ? "kiv" : "mika"}`}>{tag === "kiv" ? "KIV" : tag === "over" ? "Mika handed over" : "With Mika"}</span>;
}
