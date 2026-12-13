"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * A number that just changed (basket total, meal count, portion values) swells once, softly
 * (`animate-bump`, globals.css). Not on the first render, so opening a screen stays still.
 */
export function Bump({ value, children, className }: { value: unknown; children: ReactNode; className?: string }) {
  const [prev, setPrev] = useState(value);
  const [changes, setChanges] = useState(0);
  if (prev !== value) {
    setPrev(value);
    setChanges(changes + 1);
  }
  return (
    <span key={changes} data-bump={changes > 0 ? "" : undefined} className={cn("inline-block", changes > 0 && "animate-bump", className)}>
      {children}
    </span>
  );
}
