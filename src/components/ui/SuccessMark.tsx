"use client";

import { useState } from "react";
import { useHaptic } from "@/lib/interaction/use-haptic";
import { cn } from "@/lib/cn";

/**
 * The success state: a forest-green disc that settles in and a check that draws itself (CSS, globals.css),
 * with one success pulse on devices that have haptics. A new `signal` (e.g. a second save) replays both.
 * Decorative: the surrounding text says what happened.
 */
export function SuccessMark({ className, signal = true }: { className?: string; signal?: unknown }) {
  const [seen, setSeen] = useState(signal);
  const [run, setRun] = useState(0);
  if (seen !== signal) {
    setSeen(signal);
    setRun(run + 1);
  }
  useHaptic("success", signal);
  return (
    <svg key={run} viewBox="0 0 24 24" aria-hidden data-success-mark className={cn("success-mark shrink-0", className)}>
      <circle cx="12" cy="12" r="12" />
      <path d="M7.2 12.4l3.1 3.1 6.5-6.7" pathLength={1} />
    </svg>
  );
}
