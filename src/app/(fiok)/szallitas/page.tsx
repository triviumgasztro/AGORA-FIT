import { Screen } from "@/components/app/Screen";
import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { DeliverySettings } from "@/components/order/DeliverySettings";

export const metadata: Metadata = { title: "Szállítási beállítások" };

export default function DeliveryPage() {
  return (
    <Screen className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Profil · beállítások"
        title="Szállítási beállítások"
        description="Az itt megadott alapértelmezéseket töltjük be minden új rendelésedbe."
      />
      <Card className="max-w-4xl p-5 sm:p-6">
        <DeliverySettings />
      </Card>
    </Screen>
  );
}
