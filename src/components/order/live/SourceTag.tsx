import { cn } from "@/lib/cn";

/** The one new mark of the approved plan: where a meal comes from – the guest's diet or the public menu. */
export function SourceTag({ source, className }: { source: "terv" | "etlap"; className?: string }) {
  return (
    <span
      data-source={source}
      className={cn(
        "inline-flex h-[20px] shrink-0 items-center rounded-full px-2 text-[11px] font-semibold uppercase tracking-[0.06em]",
        source === "terv" ? "bg-forest-50 text-forest-800" : "bg-brass-light text-[#6b5326]",
        className,
      )}
    >
      {source === "terv" ? "Étrend" : "Étlap"}
    </span>
  );
}
