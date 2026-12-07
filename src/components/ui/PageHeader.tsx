import type { ReactNode } from "react";

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-5 border-b border-sand-200 pb-7 md:flex-row md:items-end md:justify-between">
      <div className="max-w-2xl">
        {eyebrow && <p className="eyebrow text-forest-700">{eyebrow}</p>}
        <h1 className="mt-2 font-serif text-4xl font-semibold leading-[1.05] tracking-tight text-ink md:text-[2.75rem]">
          {title}
        </h1>
        {description && <div className="mt-3 text-[15px] leading-relaxed text-muted">{description}</div>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-3">{actions}</div>}
    </header>
  );
}
