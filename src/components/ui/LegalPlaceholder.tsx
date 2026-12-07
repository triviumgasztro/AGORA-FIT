import { Notice } from "./Notice";

/**
 * Placeholder for legal documents. The binding text must be provided by the
 * restaurant (and reviewed by its legal adviser); we do not invent it.
 */
export function LegalPlaceholder({ title, topics }: { title: string; topics: string[] }) {
  return (
    <article>
      <p className="eyebrow text-forest-700">Jogi dokumentum</p>
      <h1 className="mt-2 font-display text-2xl font-semibold leading-tight text-ink sm:text-5xl">{title}</h1>
      <Notice tone="warning" title="A dokumentum előkészítés alatt" className="mt-8">
        A végleges szöveget az AGORA Étterem és Kávézó biztosítja. A szolgáltatás indulása előtt itt lesz elérhető.
      </Notice>
      <h2 className="mt-10 text-lg font-semibold text-ink">Tervezett tartalom</h2>
      <ul className="mt-4 flex flex-col gap-2.5 text-[15px] text-ink-soft">
        {topics.map((t) => (
          <li key={t} className="flex gap-3">
            <span aria-hidden className="mt-2.5 h-px w-3 shrink-0 bg-forest-700" />
            {t}
          </li>
        ))}
      </ul>
    </article>
  );
}
