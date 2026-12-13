import { Info, ShieldCheck, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { SuccessMark } from "./SuccessMark";

type Tone = "info" | "rule" | "warning" | "success";

const styles: Record<Tone, { box: string; icon: ReactNode }> = {
  info: {
    box: "bg-sand-100 text-ink-soft",
    icon: <Info className="size-4.5 text-muted" strokeWidth={1.75} aria-hidden />,
  },
  rule: {
    box: "bg-forest-50 text-forest-900",
    icon: <ShieldCheck className="size-4.5 text-forest-700" strokeWidth={1.75} aria-hidden />,
  },
  warning: {
    box: "bg-brass-light text-[#5f4718]",
    icon: <TriangleAlert className="size-4.5 text-brass" strokeWidth={1.75} aria-hidden />,
  },
  /** A finished save: the animated check (and a success pulse where the device has haptics). */
  success: {
    box: "bg-forest-50 text-forest-900",
    icon: null,
  },
};

export function Notice({
  tone = "info",
  title,
  children,
  className,
  signal,
}: {
  tone?: Tone;
  title?: string;
  children: ReactNode;
  className?: string;
  /** tone="success": a new value (e.g. the next save's result) replays the check and the pulse. */
  signal?: unknown;
}) {
  const s = styles[tone];
  return (
    <div
      role={tone === "success" ? "status" : undefined}
      className={cn("flex gap-3 rounded-[var(--radius-control)] px-4 py-3.5 type-body leading-relaxed", s.box, className)}
    >
      <span className="mt-0.5 shrink-0">{tone === "success" ? <SuccessMark className="size-4.5" signal={signal ?? true} /> : s.icon}</span>
      <div>
        {title && <p className="font-semibold">{title}</p>}
        <div className={cn(title && "mt-0.5")}>{children}</div>
      </div>
    </div>
  );
}
