"use client";

import { useState, useSyncExternalStore } from "react";
import { Vibrate } from "lucide-react";
import { haptic, hapticsEnabled, hapticsSupported, setHapticsEnabled } from "@/lib/interaction/haptics";

const noSubscribe = () => () => {};

/**
 * Settings row: the guest can turn the haptic feedback off (stored on this device only). Shown only where
 * the device can vibrate from a web page (Android); on iPhone and desktop there is nothing to switch.
 */
export function HapticsToggle() {
  const supported = useSyncExternalStore(noSubscribe, hapticsSupported, () => false);
  const stored = useSyncExternalStore(noSubscribe, hapticsEnabled, () => true);
  const [choice, setChoice] = useState<boolean | null>(null);
  if (!supported) return null;
  const on = choice ?? stored;
  return (
    <li className="border-b border-sand-100 last:border-0" data-haptics-toggle>
      <label className="flex min-h-14 w-full cursor-pointer items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-sand-100/50">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-forest-50 text-forest-800">
          <Vibrate className="size-[18px]" strokeWidth={1.6} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block type-small font-medium text-ink">Rezgő visszajelzés</span>
          <span className="block type-small text-muted">Finom rezgés fontos gombnyomásnál és sikeres műveletnél</span>
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={on}
          onChange={(e) => {
            setHapticsEnabled(e.target.checked);
            setChoice(e.target.checked);
            if (e.target.checked) haptic("tap");
          }}
          className="peer sr-only"
        />
        <span
          aria-hidden
          className="relative h-[30px] w-[50px] shrink-0 rounded-full bg-sand-300 transition-colors duration-200 peer-checked:bg-forest-800 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-forest-700 after:absolute after:left-[2px] after:top-[2px] after:size-[26px] after:rounded-full after:bg-white after:shadow-[0_1px_3px_rgb(16_22_20/0.25)] after:transition-[translate] after:duration-200 after:ease-[var(--ease-out-soft)] peer-checked:after:translate-x-5"
        />
      </label>
    </li>
  );
}
