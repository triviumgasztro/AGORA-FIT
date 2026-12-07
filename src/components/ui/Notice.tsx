import { Info, ShieldCheck, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

type Tone = "info" | "rule" | "warning";

const styles: Record<Tone, { box: string; icon: ReactNode }> = {
  info: {
    box: "border-sand-200 bg-sand-100/60 text-ink-soft",
    icon: <Info className="size-4.5 text-muted" strokeWidth={1.75} aria-hidden />,
  },
  rule: {
    box: "border-forest-800/15 bg-forest-50 text-forest-900",
    icon: <ShieldCheck className="size-4.5 text-forest-700" strokeWidth={1.75} aria-hidden />,
  },
  warning: {
    box: "border-brass/30 bg-brass-light text-[#5f4718]",
    icon: <TriangleAlert className="size-4.5 text-brass" strokeWidth={1.75} aria-hidden />,
  },
};

export function Notice({
  tone = "info",
  title,
  children,
  className,
}: {
  tone?: Tone;
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  const s = styles[tone];
  return (
    <div className={cn("flex gap-3 rounded-2xl border px-4 py-3.5 text-sm leading-relaxed", s.box, className)}>
      <span className="mt-0.5 shrink-0">{s.icon}</span>
      <div>
        {title && <p className="font-semibold">{title}</p>}
        <div className={cn(title && "mt-0.5")}>{children}</div>
      </div>
    </div>
  );
}
