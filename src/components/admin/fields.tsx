import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

/* Compact form controls for the admin screens (denser than the guest forms). */

const control =
  "w-full rounded-[10px] border border-sand-200 bg-white px-3 text-[14px] text-ink placeholder:text-muted/70 focus:border-forest-700 focus:outline-none focus:ring-2 focus:ring-forest-700/15";

function Label({ label, hint, className, children }: { label: string; hint?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <label className={cn("flex min-w-0 flex-col gap-1", className)}>
      <span className="text-[12.5px] font-medium text-ink-soft">{label}</span>
      {children}
      {hint && <span className="text-[12px] text-muted">{hint}</span>}
    </label>
  );
}

export function Input({ label, hint, className, ...props }: { label: string; hint?: ReactNode } & ComponentProps<"input">) {
  return (
    <Label label={label} hint={hint} className={className}>
      <input className={cn(control, "h-10")} {...props} />
    </Label>
  );
}

export function NumberInput({ label, hint, className, ...props }: { label: string; hint?: ReactNode } & ComponentProps<"input">) {
  return (
    <Label label={label} hint={hint} className={className}>
      <input inputMode="decimal" className={cn(control, "h-10 tabular-nums")} {...props} />
    </Label>
  );
}

export function TextBox({ label, hint, className, ...props }: { label: string; hint?: ReactNode } & ComponentProps<"textarea">) {
  return (
    <Label label={label} hint={hint} className={className}>
      <textarea className={cn(control, "min-h-20 py-2 leading-relaxed")} {...props} />
    </Label>
  );
}

export function Select({
  label,
  hint,
  className,
  options,
  ...props
}: { label: string; hint?: ReactNode; options: { value: string | number; label: string }[] } & ComponentProps<"select">) {
  return (
    <Label label={label} hint={hint} className={className}>
      <select className={cn(control, "h-10")} {...props}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Label>
  );
}

export function Check({ label, hint, className, ...props }: { label: ReactNode; hint?: ReactNode } & ComponentProps<"input">) {
  return (
    <label className={cn("flex min-h-6 cursor-pointer items-start gap-2 text-[14px] text-ink-soft", className)}>
      <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-forest-800" {...props} />
      <span>
        {label}
        {hint && <span className="block text-[12px] text-muted">{hint}</span>}
      </span>
    </label>
  );
}

export function Section({ title, description, actions, children, className }: { title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-[var(--radius-card)] border border-sand-200 bg-paper p-5", className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-[19px] font-medium text-ink">{title}</h2>
          {description && <p className="mt-0.5 max-w-2xl text-[13px] text-muted">{description}</p>}
        </div>
        {actions}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function Badge({ tone = "neutral", children }: { tone?: "neutral" | "good" | "warn" | "bad"; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-[11.5px] font-semibold whitespace-nowrap",
        tone === "neutral" && "bg-sand-100 text-ink-soft",
        tone === "good" && "bg-forest-50 text-forest-800",
        tone === "warn" && "bg-brass-light text-[#5f4718]",
        tone === "bad" && "bg-danger-light text-danger",
      )}
    >
      {children}
    </span>
  );
}

export function Table({ head, children, empty, label }: { head: ReactNode[]; children: ReactNode; empty?: boolean; label?: string }) {
  return (
    // Focusable so a keyboard user can scroll a table wider than the screen (WCAG 2.1.1).
    <div
      tabIndex={0}
      role="region"
      aria-label={label ?? "Táblázat"}
      className="overflow-x-auto rounded-[var(--radius-card)] border border-sand-200 bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest-800"
    >
      <table className="w-full min-w-[640px] text-left text-[13.5px]">
        <thead className="border-b border-sand-200 bg-sand-100/60 text-[12px] text-muted">
          <tr>
            {head.map((h, i) => (
              <th key={i} className="px-3 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-sand-200">{children}</tbody>
      </table>
      {empty && <p className="px-3 py-6 text-center text-[13px] text-muted">Még nincs adat.</p>}
    </div>
  );
}

export function PageTitle({ eyebrow, title, children }: { eyebrow?: string; title: string; children?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1 className="font-display text-[28px] font-medium leading-tight text-ink">{title}</h1>
      </div>
      {children}
    </header>
  );
}
