"use client";

import { useSyncExternalStore } from "react";

const TICK_MS = 30_000;

function subscribe(onChange: () => void) {
  const id = window.setInterval(onChange, TICK_MS);
  window.addEventListener("focus", onChange);
  return () => {
    window.clearInterval(id);
    window.removeEventListener("focus", onChange);
  };
}

// Rounded to the tick, so the snapshot is stable between renders.
const getSnapshot = () => Math.floor(Date.now() / TICK_MS) * TICK_MS;
const getServerSnapshot = () => null;

/**
 * The current time, refreshed every 30 seconds and on window focus, so
 * ordering windows close on their own when a deadline passes. `null` while
 * pre-rendering: the page is static, the real time comes from the browser.
 */
export function useNow(): number | null {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
