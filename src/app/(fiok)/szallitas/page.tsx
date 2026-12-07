import type { Metadata } from "next";
import { Screen, ScreenHeader } from "@/components/app/Screen";
import { DeliverySettings } from "@/components/order/DeliverySettings";
import { liveCustomer } from "@/server/auth/session";
import { getMyDeliveryProfile } from "@/server/dal/customer";

export const metadata: Metadata = { title: "Szállítás" };

export default async function DeliveryPage() {
  const live = await liveCustomer();
  const saved = live ? await getMyDeliveryProfile(live.db, live.user) : null;
  return (
    <Screen className="max-w-3xl">
      <ScreenHeader
        back={{ href: "/profil", label: "Fiók" }}
        title="Szállítás"
        description="Az itt megadott alapértelmezéseket töltjük be minden új rendelésedbe."
      />
      <DeliverySettings live={live !== null} saved={saved} />
    </Screen>
  );
}
