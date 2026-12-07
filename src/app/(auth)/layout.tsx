import Link from "next/link";
import { Logo } from "@/components/layout/Logo";

/** Sign-in screens: the app's entry, a single focused form. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-cream">
      <header className="flex h-16 items-center px-5 sm:px-8">
        <Logo href="/belepes" size="sm" />
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pb-12 pt-4 sm:items-center sm:pt-0">
        <div className="w-full max-w-[460px] rounded-[var(--radius-card)] border border-sand-200 bg-paper p-6 sm:p-8">
          {children}
        </div>
      </main>
      <footer className="flex justify-center gap-5 pb-6 text-[12.5px] text-muted">
        <Link href="/aszf" className="hover:text-forest-800">ÁSZF</Link>
        <Link href="/adatkezeles" className="hover:text-forest-800">Adatkezelés</Link>
      </footer>
    </div>
  );
}
