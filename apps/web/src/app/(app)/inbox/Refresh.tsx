"use client";
// Keeps the inbox current: refreshes every few seconds while the page is visible (no refresh while typing
// would lose anything: the composer keeps its own state).
import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function Refresh({ every = 5000 }: { every?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, every);
    return () => clearInterval(t);
  }, [router, every]);
  return null;
}
