import { useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/cn";

const control =
  "w-full rounded-[var(--radius-control)] border border-sand-200 bg-white px-4 type-small text-ink placeholder:text-muted/70 transition-colors focus:border-forest-700 focus:outline-none focus:ring-2 focus:ring-forest-700/15 aria-[invalid=true]:border-danger";

interface FieldShellProps {
  label: string;
  hint?: ReactNode;
  error?: string;
  className?: string;
}

function FieldShell({
  id,
  label,
  hint,
  error,
  className,
  children,
}: FieldShellProps & { id: string; children: ReactNode }) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="type-small font-medium text-ink-soft">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="type-small text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="type-small text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function TextField({
  label,
  hint,
  error,
  className,
  id: idProp,
  ...props
}: FieldShellProps & ComponentProps<"input">) {
  const autoId = useId();
  const id = idProp ?? autoId;
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} className={className}>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        className={cn(control, "h-12")}
        {...props}
      />
    </FieldShell>
  );
}

export function TextArea({
  label,
  hint,
  error,
  className,
  id: idProp,
  ...props
}: FieldShellProps & ComponentProps<"textarea">) {
  const autoId = useId();
  const id = idProp ?? autoId;
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} className={className}>
      <textarea
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        className={cn(control, "min-h-24 py-3 leading-relaxed")}
        {...props}
      />
    </FieldShell>
  );
}

export function Checkbox({
  label,
  description,
  className,
  ...props
}: { label: ReactNode; description?: ReactNode } & ComponentProps<"input">) {
  return (
    <label className={cn("flex min-h-6 cursor-pointer items-start gap-3 type-body text-ink-soft", className)}>
      <input
        type="checkbox"
        className="mt-0.5 size-4.5 shrink-0 cursor-pointer rounded border-sand-300 accent-forest-800"
        {...props}
      />
      <span>
        {label}
        {description && <span className="mt-0.5 block type-small text-muted">{description}</span>}
      </span>
    </label>
  );
}
