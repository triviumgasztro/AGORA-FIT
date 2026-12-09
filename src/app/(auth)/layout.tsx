import Link from "next/link";
import { Logo } from "@/components/layout/Logo";

/**
 * Sign-in screens: the brand green above (beside, on large screens) and one
 * focused form on a cream sheet. No stock photo stands in for AGORA's dishes.
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-forest-800 lg:flex-row">
      <section className="relative flex min-h-[30dvh] flex-col items-center justify-center px-6 pb-12 pt-[calc(2.5rem+env(safe-area-inset-top))] text-center lg:min-h-dvh lg:w-[44%] lg:items-start lg:justify-between lg:px-14 lg:py-14 lg:text-left">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_80%_at_20%_0%,rgb(255_255_255/0.07),transparent_60%)]"
        />
        <Logo tone="light" size="lg" href="/belepes" className="relative" />
        <p className="relative mt-4 max-w-xs text-[14.5px] leading-relaxed text-cream/75 lg:mt-0 lg:max-w-sm lg:font-display lg:text-[2.125rem] lg:font-medium lg:leading-tight lg:text-cream">
          Az edződ étrendje szerint, frissen, az AGORA konyhájából.
        </p>
        <p className="relative hidden text-[12.5px] text-cream/55 lg:block">AGORA Étterem és Kávézó</p>
      </section>

      <main className="-mt-6 flex flex-1 flex-col rounded-t-[var(--radius-sheet)] bg-cream lg:mt-0 lg:rounded-none">
        <div className="mx-auto flex w-full max-w-[420px] flex-1 flex-col justify-center px-6 py-10 lg:py-16">{children}</div>
        <footer className="flex justify-center gap-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-[12.5px] text-muted">
          <Link href="/aszf" className="-my-3 inline-block py-3 hover:text-forest-800">
            ÁSZF
          </Link>
          <Link href="/adatkezeles" className="-my-3 inline-block py-3 hover:text-forest-800">
            Adatkezelés
          </Link>
        </footer>
      </main>
    </div>
  );
}
