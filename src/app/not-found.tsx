import { ButtonLink } from "@/components/ui/Button";
import { Logo } from "@/components/layout/Logo";

export default function NotFound() {
  return (
    <main className="animate-rise flex min-h-dvh flex-col items-center justify-center gap-6 px-6 text-center">
      <Logo size="lg" />
      <p className="eyebrow">404</p>
      <h1 className="-mt-3 font-display text-[1.75rem] font-bold text-ink">Ezt az oldalt nem találjuk</h1>
      <p className="max-w-md text-muted">Lehet, hogy a hivatkozás elavult, vagy elírás történt a címben.</p>
      <ButtonLink href="/vezerlopult">Vissza a kezdőlapra</ButtonLink>
    </main>
  );
}
