import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

type Tone = "forest" | "neutral" | "brass" | "outline";

const tones: Record<Tone, string> = {
  forest: "bg-forest-50 text-forest-800 ring-forest-800/15",
  neutral: "bg-sand-100 text-ink-soft ring-sand-300/60",
  brass: "bg-brass-light text-[#7a5b26] ring-brass/25",
  outline: "bg-transparent text-muted ring-sand-300",
};

export function Badge({
  tone = "neutral",
  children,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
