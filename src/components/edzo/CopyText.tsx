"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { buttonStyle } from "@/components/admin/button-style";

/** A text with a copy button (the invitation message). */
export function CopyText({ text, label = "Másolás" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
      <p className="min-w-0 flex-1 rounded-[10px] border border-sand-200 bg-white px-3 py-2 text-[13.5px] break-words text-ink" data-testid="invite">
        {text}
      </p>
      <button type="button" className={buttonStyle("secondary")} onClick={() => navigator.clipboard?.writeText(text).then(() => setCopied(true))}>
        {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
        {copied ? "Másolva" : label}
      </button>
    </div>
  );
}
