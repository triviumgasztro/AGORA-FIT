"use client";

import { startTransition, useActionState, useState, type FormEvent, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { adminAction, type AdminFormState } from "@/app/actions/admin";
import { cn } from "@/lib/cn";
import { buttonStyle } from "./button-style";

/**
 * Every admin form posts to the one admin server action with an operation name (`op`)
 * and hidden ids. The reply – saved, or the reason it was refused – appears next to the
 * button. A one-time secret (a temporary password) is shown in a box to copy.
 */
export function AdminForm({
  action = adminAction,
  id,
  op,
  hidden = {},
  children,
  submitLabel = "Mentés",
  variant = "primary",
  layout = "block",
  confirm,
  resetOnSuccess = false,
  className,
}: {
  /** The server action to post to; the trainer's screens pass their own. */
  action?: (prev: AdminFormState, data: FormData) => Promise<AdminFormState>;
  /** Lets inputs elsewhere on the page belong to this form (their `form` attribute). */
  id?: string;
  op: string;
  hidden?: Record<string, string | number | boolean>;
  children?: ReactNode;
  submitLabel?: string;
  variant?: "primary" | "secondary" | "danger" | "link";
  layout?: "block" | "inline";
  /** Asks before sending (for disabling, revoking…). */
  confirm?: string;
  resetOnSuccess?: boolean;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const resetKey = resetOnSuccess && state?.ok ? state.at : 0;

  return (
    <form
      key={resetKey}
      id={id}
      // Submitted by hand, not through the `action` prop: React resets a form after an action
      // even when the server refused it, which would wipe what the admin typed.
      onSubmit={(e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (confirm && !window.confirm(confirm)) return;
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
      className={cn(layout === "inline" ? "flex flex-wrap items-end gap-2" : "flex flex-col gap-4", className)}
    >
      <input type="hidden" name="op" value={op} />
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={String(v)} />
      ))}
      {children}
      <div className={cn("flex flex-wrap items-center gap-3", layout === "block" && "pt-1")}>
        <button type="submit" disabled={pending} className={buttonStyle(variant)}>
          {pending ? "Mentés…" : submitLabel}
        </button>
        {state && !state.secret && (
          <p role={state.ok ? "status" : "alert"} className={cn("text-[13px]", state.ok ? "text-forest-700" : "text-danger")}>
            {state.message}
          </p>
        )}
      </div>
      {state?.secret && <Secret message={state.message} secret={state.secret} />}
    </form>
  );
}

function Secret({ message, secret }: { message: string; secret: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div role="status" className="rounded-[var(--radius-card)] border border-brass/40 bg-brass-light p-4 text-[13.5px] text-[#5f4718]">
      <p>{message}</p>
      <div className="mt-3 flex items-center gap-3">
        <code className="rounded-md bg-white px-3 py-1.5 font-mono text-[15px] tracking-wider text-ink" data-testid="secret">
          {secret}
        </code>
        <button
          type="button"
          className={buttonStyle("secondary")}
          onClick={() => navigator.clipboard?.writeText(secret).then(() => setCopied(true))}
        >
          {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
          {copied ? "Másolva" : "Másolás"}
        </button>
      </div>
    </div>
  );
}
