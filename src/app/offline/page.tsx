import type { Metadata } from "next";
import { WifiOff } from "lucide-react";

export const metadata: Metadata = { title: "Nincs kapcsolat" };

export default function OfflinePage() {
  return (
    <main className="screen-x flex min-h-dvh flex-col items-center justify-center text-center">
      <WifiOff className="size-7 text-forest-800" strokeWidth={1.5} aria-hidden />
      <h1 className="type-display mt-5 text-ink">Nincs internetkapcsolat</h1>
      <p className="mt-2 max-w-xs text-[15px] leading-relaxed text-muted">
        Az oldalak kapcsolat nélkül nem töltődnek be: a rendelési és allergénadatokat mindig frissen mutatjuk, régi
        másolatból soha. Próbáld újra, amint újra online vagy.
      </p>
      {/* A plain link: a full reload checks the connection again. */}
      <a href="/vezerlopult" className="press mt-8 inline-flex h-12 items-center rounded-[var(--radius-control)] bg-forest-800 px-6 text-[15px] font-semibold text-cream">
        Újrapróbálom
      </a>
    </main>
  );
}
