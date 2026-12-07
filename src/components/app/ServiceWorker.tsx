"use client";

import { useEffect } from "react";

/** Registers the service worker (offline fallback, cached assets) in production builds. */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
      // Without a service worker the app still works; it just has no offline page.
    });
  }, []);
  return null;
}
