"use client";

import { useEffect } from "react";
import { haptic, type HapticKind } from "./haptics";

/**
 * One pulse each time `signal` changes to a truthy value (e.g. a form's new result object).
 * Not on a falsy signal, so an empty initial state stays silent.
 */
export function useHaptic(kind: HapticKind, signal: unknown) {
  useEffect(() => {
    if (signal) haptic(kind);
  }, [kind, signal]);
}
