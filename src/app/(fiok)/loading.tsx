import { Skeleton } from "@/components/ui/Skeleton";

/**
 * Shown while a screen loads: the calm outline of the layout with a faint light sweep, then the content.
 * It fades in after a short moment, so a fast screen change shows no flash of placeholders.
 */
export default function Loading() {
  return (
    <div className="screen-x animate-fade pt-3 [animation-delay:120ms] lg:pt-10" role="status" aria-label="Betöltés">
      <Skeleton className="h-3.5 w-32 rounded-full" />
      <Skeleton className="mt-3 h-8 w-56 rounded-full" />
      <Skeleton className="mt-8 aspect-[4/3] w-full max-w-xl rounded-[var(--radius-photo)]" />
      <div className="mt-6 flex gap-3">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="size-[72px] rounded-[var(--radius-photo)]" />
        ))}
      </div>
    </div>
  );
}
