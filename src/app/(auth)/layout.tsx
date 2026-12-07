import { Logo } from "@/components/layout/Logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-forest-800 p-12 text-cream lg:flex">
        <Logo tone="light" size="lg" />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-32 top-1/4 size-[480px] rounded-full border border-cream/10"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-12 top-[38%] size-[300px] rounded-full border border-cream/10"
        />
        <blockquote className="relative max-w-md">
          <p className="font-serif text-[2.4rem] font-medium leading-[1.1]">
            „Pontosan azt esszük, amit az edző előírt – csak most valaki más főzi meg.”
          </p>
          <footer className="mt-6 text-sm text-cream/60">Az AGORA FIT alapelve</footer>
        </blockquote>
        <p className="relative text-[13px] text-cream/50">AGORA FIT – fitnesz étkezések heti rendeléssel</p>
      </aside>

      <main className="flex flex-col px-5 py-8 sm:px-10">
        <div className="lg:hidden">
          <Logo />
        </div>
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-md">{children}</div>
        </div>
      </main>
    </div>
  );
}
