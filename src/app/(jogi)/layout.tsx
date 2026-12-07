import { Logo } from "@/components/layout/Logo";
import { RESTAURANT } from "@/data/ordering";

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-sand-200">
        <div className="mx-auto flex max-w-3xl items-center px-5 py-6 sm:px-8">
          <Logo />
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-12 sm:px-8 sm:py-16">{children}</main>
      <footer className="border-t border-sand-200">
        <p className="mx-auto max-w-3xl px-5 py-8 text-[13px] text-muted sm:px-8">© 2026 {RESTAURANT.name}</p>
      </footer>
    </div>
  );
}
