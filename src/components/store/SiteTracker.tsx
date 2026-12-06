"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/** Sends a cookie-free page-view beacon on each storefront navigation (skipped when Do Not Track is on). */
export function SiteTracker() {
  const pathname = usePathname();
  const first = useRef(true);
  useEffect(() => {
    if (typeof navigator === "undefined" || navigator.doNotTrack === "1") return;
    const body = JSON.stringify({ path: pathname, referrer: first.current ? document.referrer : undefined });
    first.current = false;
    if (navigator.sendBeacon) navigator.sendBeacon("/api/analytics/event", new Blob([body], { type: "application/json" }));
    else void fetch("/api/analytics/event", { method: "POST", body, headers: { "Content-Type": "application/json" }, keepalive: true });
  }, [pathname]);
  return null;
}
