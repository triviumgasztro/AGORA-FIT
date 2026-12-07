import { Logo } from "@/components/layout/Logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="hidden flex-col justify-between bg-forest-800 p-12 text-cream lg:flex">
        <Logo tone="light" size="lg" />
        <div className="max-w-md">
          <p className="font-serif text-[2.4rem] font-medium leading-[1.1]">Az edződ étrendje, a mi konyhánkból.</p>
          <p className="mt-5 text-[15px] leading-relaxed text-cream/70">
            Grammra pontosan azt főzzük meg, amit a személyi edződ előírt – csere és módosítás nélkül.
          </p>
        </div>
        <p className="text-[13px] text-cream/50">AGORA Étterem és Kávézó · napi és heti rendelés</p>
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
