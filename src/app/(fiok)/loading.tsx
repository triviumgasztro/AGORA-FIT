/** Shown while a screen loads: the calm outline of the layout, then a fade to the content. */
export default function Loading() {
  return (
    <div className="screen-x animate-pulse-soft pt-3 lg:pt-10" role="status" aria-label="Betöltés">
      <div className="h-3.5 w-32 rounded-full bg-sand-200" />
      <div className="mt-3 h-8 w-56 rounded-full bg-sand-200" />
      <div className="mt-8 aspect-[4/3] w-full max-w-xl rounded-[var(--radius-photo)] bg-sand-200" />
      <div className="mt-6 flex gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="size-[72px] rounded-[var(--radius-photo)] bg-sand-200" />
        ))}
      </div>
    </div>
  );
}
