"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * Bottom sheet on phones, side panel on large screens. Built on <dialog> for
 * focus handling, Esc and screen readers; animated with CSS (globals.css).
 */
export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        // A click on the backdrop (the dialog itself, outside the panel) closes the sheet.
        if (e.target === e.currentTarget) onClose();
      }}
      className="sheet fixed inset-0 h-dvh w-screen open:flex open:flex-col lg:open:flex-row"
    >
      <div
        className={cn(
          "sheet-panel mt-auto flex max-h-[92dvh] w-full flex-col rounded-t-[var(--radius-sheet)] bg-cream shadow-[0_-12px_40px_-20px_rgb(16_22_20/0.35)]",
          "lg:ml-auto lg:mt-0 lg:h-dvh lg:max-h-none lg:w-[460px] lg:rounded-none lg:rounded-l-[var(--radius-sheet)]",
          className,
        )}
      >
        <div aria-hidden className="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-sand-300 lg:hidden" />
        <div className="flex shrink-0 items-start justify-between gap-4 px-5 pb-3 pt-4 lg:px-7 lg:pt-7">
          <div className="min-w-0">
            <h2 id={titleId} className="font-display text-[1.375rem] font-bold leading-tight text-ink">
              {title}
            </h2>
            {description && <p className="mt-1 text-[13.5px] text-muted">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Bezárás"
            className="press -mr-1.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-sand-100 text-ink-soft hover:bg-sand-200"
          >
            <X className="size-[18px]" strokeWidth={1.75} aria-hidden />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6 lg:px-7">{children}</div>
        {footer && (
          <div className="shrink-0 border-t border-sand-200 px-5 pb-[calc(16px+env(safe-area-inset-bottom))] pt-3 lg:px-7">
            {footer}
          </div>
        )}
      </div>
    </dialog>
  );
}
