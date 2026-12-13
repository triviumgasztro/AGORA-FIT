"use client";

import { useEffect } from "react";
import { haptic, isHapticKind } from "@/lib/interaction/haptics";

/**
 * The guest app's tap feedback in one place: a single delegated listener. Any element marked
 * `data-haptic="select" | "tap" | ...` gives that pulse when it is activated (click, tap, Enter, Space).
 * Disabled controls fire no click, so they stay silent; nested marked elements give one pulse (the layer
 * merges pulses of one gesture). Haptics are a no-op where the device has none (iOS, desktop).
 *
 * The pulse is asked for right after the click has been handled (a 0 ms timeout): when the handler itself
 * gives a stronger answer (a warning for a wrong form, a success), that one is the only pulse felt.
 */
export function InteractionLayer() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      const el = target.closest("[data-haptic]");
      if (!el || el.matches(":disabled, [aria-disabled='true']")) return;
      const kind = el.getAttribute("data-haptic");
      if (isHapticKind(kind)) window.setTimeout(() => haptic(kind), 0);
    };
    // Capture: a handler that stops propagation does not swallow the feedback.
    document.addEventListener("click", onClick, { capture: true, passive: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, []);
  return null;
}
