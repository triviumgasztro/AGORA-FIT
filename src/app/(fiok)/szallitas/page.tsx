import type { Metadata } from "next";
import { Screen, ScreenHeader } from "@/components/app/Screen";
import { DeliverySettings } from "@/components/order/DeliverySettings";

export const metadata: Metadata = { title: "Szállítás" };

export default function DeliveryPage() {
  return (
    <Screen className="max-w-3xl">
      <ScreenHeader
        back={{ href: "/profil", label: "Fiók" }}
        title="Szállítás"
        description="Az itt megadott alapértelmezéseket töltjük be minden új rendelésedbe."
      />
      <DeliverySettings />
    </Screen>
  );
}
