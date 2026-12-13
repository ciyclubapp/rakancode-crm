// Text size choice, read on the server from the rc_text cookie.
export type TextSize = "small" | "regular" | "large";

export function textSizeFrom(v: string | undefined): TextSize {
  return v === "small" || v === "large" ? v : "regular";
}
