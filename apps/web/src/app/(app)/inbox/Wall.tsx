"use client";
// The message area: starts at the newest message and follows new ones unless you have scrolled up to read.
import { useEffect, useRef, type ReactNode } from "react";

export function Wall({ count, children }: { count: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    if (first.current || nearBottom) el.scrollTop = el.scrollHeight;
    first.current = false;
  }, [count]);
  return <div ref={ref} className="ibx-wall" role="log" aria-label="Messages" aria-live="polite">{children}</div>;
}
