import { cn } from "@/lib/cn";

/** Admin button look; a plain function, usable from server and client components alike. */
export function buttonStyle(variant: "primary" | "secondary" | "danger" | "link" = "primary") {
  return cn(
    "press inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-4 text-[13.5px] font-semibold whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-45",
    variant === "primary" && "bg-forest-800 text-cream hover:bg-forest-900",
    variant === "secondary" && "border border-sand-300 text-ink hover:border-forest-800/40 hover:bg-white",
    variant === "danger" && "border border-danger/30 text-danger hover:bg-danger-light",
    variant === "link" && "-my-2 h-auto px-0 py-2 text-forest-800 underline-offset-4 hover:underline",
  );
}
