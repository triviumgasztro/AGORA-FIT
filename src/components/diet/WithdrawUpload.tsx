"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { withdrawDietUploadAction } from "@/app/actions/diet-upload";

/** Withdraws a submitted upload that nobody has started to review yet (0028). Asks once before it does. */
export function WithdrawUpload({ id }: { id: number }) {
  const [pending, start] = useTransition();
  const [ask, setAsk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  if (!ask)
    return (
      <button type="button" data-upload-withdraw={id} onClick={() => setAsk(true)} className="type-small font-medium text-forest-800 underline-offset-2 hover:underline">
        Visszavonás
      </button>
    );
  return (
    <span className="flex flex-wrap items-center gap-3 type-small">
      <span className="text-ink-soft">Biztosan visszavonod?</span>
      <button
        type="button"
        data-upload-withdraw-confirm={id}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await withdrawDietUploadAction(id);
            if (!r.ok) setError(r.error);
            else router.refresh();
          })
        }
        className="font-medium text-danger underline-offset-2 hover:underline"
      >
        Igen, visszavonom
      </button>
      <button type="button" onClick={() => setAsk(false)} className="text-muted underline-offset-2 hover:underline">
        Mégsem
      </button>
      {error && <span className="w-full text-danger">{error}</span>}
    </span>
  );
}
