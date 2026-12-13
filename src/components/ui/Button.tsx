import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";
import type { HapticKind } from "@/lib/interaction/haptics";

type Variant = "primary" | "secondary" | "ghost" | "light";
type Size = "sm" | "md" | "lg";

const base =
  "press inline-flex items-center justify-center gap-2 rounded-[var(--radius-control)] font-semibold disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap";

const variants: Record<Variant, string> = {
  primary: "bg-forest-800 text-cream hover:bg-forest-900",
  secondary: "border border-sand-300 bg-transparent text-ink hover:border-forest-800/40 hover:bg-white",
  ghost: "bg-transparent text-forest-800 hover:bg-forest-50/70",
  light: "bg-cream text-forest-900 hover:bg-white",
};

const sizes: Record<Size, string> = {
  sm: "h-9 px-4 text-[13.5px] rounded-full",
  md: "h-12 px-6 text-[15px]",
  lg: "h-[3.25rem] px-8 text-[15px]",
};

interface StyleProps {
  variant?: Variant;
  size?: Size;
  className?: string;
  children: ReactNode;
  /**
   * Haptic pulse on press (InteractionLayer; only where the device has haptics). Primary buttons, the
   * important actions, give a light "tap" by default; `false` silences one.
   */
  haptic?: HapticKind | false;
}

const hapticOf = (variant: Variant = "primary", haptic?: HapticKind | false) =>
  haptic === false ? undefined : (haptic ?? (variant === "primary" ? "tap" : undefined));

export function buttonClasses({ variant = "primary", size = "md", className }: Omit<StyleProps, "children">) {
  return cn(base, variants[variant], sizes[size], className);
}

export function Button({
  variant,
  size,
  className,
  children,
  type = "button",
  haptic,
  ...props
}: StyleProps & ComponentProps<"button">) {
  return (
    <button type={type} className={buttonClasses({ variant, size, className })} data-haptic={hapticOf(variant, haptic)} {...props}>
      {children}
    </button>
  );
}

export function ButtonLink({
  variant,
  size,
  className,
  children,
  haptic,
  ...props
}: StyleProps & ComponentProps<typeof Link>) {
  return (
    <Link className={buttonClasses({ variant, size, className })} data-haptic={hapticOf(variant, haptic)} {...props}>
      {children}
    </Link>
  );
}
