import type { Metadata } from "next";
import { Screen, ScreenHeader } from "@/components/app/Screen";
import { OrderFlow } from "@/components/order/OrderFlow";
import { ButtonLink } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { liveCustomer } from "@/server/auth/session";

export const metadata: Metadata = { title: "Rendelés" };

export default async function OrderPage() {
  const live = await liveCustomer();
  return (
    <Screen>
      <ScreenHeader eyebrow="Új rendelés" title="Rendelés" />
      {live ? (
        // The order flow still runs on the sample diet and prices; placing an order in the
        // database is stage 4, so it is not offered here instead of pretending to work.
        <div className="max-w-2xl animate-rise">
          <Notice tone="info" title="A rendelés a következő szakaszban nyílik meg">
            A fiókod, az étrended és a szállítási beállításaid már valódiak. A rendelés leadása, az árazás és a fizetés
            bekötése a következő fejlesztési szakaszban készül el – addig innen nem lehet rendelni.
          </Notice>
          <ButtonLink href="/szallitas" variant="secondary" className="mt-5">
            Szállítási beállítások
          </ButtonLink>
        </div>
      ) : (
        <OrderFlow />
      )}
    </Screen>
  );
}
