// Initials and a steady colour per person, so the same contact always gets the same circle.
const PAIRS: [string, string][] = [
  ["#E0E7FF", "#3730A3"], ["#FCE7F3", "#9D174D"], ["#FEF3C7", "#92400E"], ["#DCFCE7", "#166534"],
  ["#FFE4E6", "#9F1239"], ["#E0F2FE", "#075985"], ["#EDE9FE", "#5B21B6"], ["#FFEDD5", "#9A3412"],
];

export function initials(name: string): string {
  // Letters and digits only, so "Linggam (WhatsApp test)" gives "LW", not "L(".
  const words = name.replace(/^[@+]/, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!words.length) return "?";
  if (/^\d/.test(words[0]!)) return "#";
  return (words.length > 1 ? words[0]![0]! + words[1]![0]! : words[0]!.slice(0, 2)).toUpperCase();
}

export function colours(seed: string): { background: string; color: string } {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const [background, color] = PAIRS[h % PAIRS.length]!;
  return { background, color };
}

/** "Today", "Yesterday", a weekday this week, else a date; Malaysian time. */
export function dayLabel(iso: string, now = new Date()): string {
  const tz = "Asia/Kuala_Lumpur";
  const key = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(d);
  const d = new Date(iso);
  const days = Math.round((Date.parse(key(now)) - Date.parse(key(d))) / 86400000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return new Intl.DateTimeFormat("en-MY", { timeZone: tz, weekday: "long" }).format(d);
  return new Intl.DateTimeFormat("en-MY", { timeZone: tz, weekday: "short", day: "numeric", month: "short", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" }).format(d);
}

export function timeLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-MY", { timeZone: "Asia/Kuala_Lumpur", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

export function listTime(iso: string, now = new Date()): string {
  const day = dayLabel(iso, now);
  if (day === "Today") return timeLabel(iso);
  if (day === "Yesterday") return "Yesterday";
  return new Intl.DateTimeFormat("en-MY", { timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short" }).format(new Date(iso));
}
