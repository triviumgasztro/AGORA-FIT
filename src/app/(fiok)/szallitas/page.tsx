import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { DeliverySettings } from "@/components/order/DeliverySettings";

export const metadata: Metadata = { title: "Szállítás és átvétel" };

export default function DeliveryPage() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Beállítások"
        title="Szállítás és átvétel"
        description="Az itt megadott alapértelmezéseket töltjük be minden új heti rendelésedbe."
      />
      <Card className="max-w-4xl p-5 sm:p-8">
        <DeliverySettings />
      </Card>
    </div>
  );
}
