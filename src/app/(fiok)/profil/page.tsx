import type { Metadata } from "next";
import { FileText, LogOut, ReceiptText, Scale, ShieldCheck, Truck, UserRound } from "lucide-react";
import { Screen, ScreenHeader } from "@/components/app/Screen";
import { SettingsGroup, SettingsRow } from "@/components/app/Settings";
import { customer, customerFullName, savedDeliveryPreferences } from "@/data/customer";
import { DELIVERY_TIME_SLOTS, PICKUP_TIME_SLOTS } from "@/data/ordering";
import { currentDiet } from "@/data/meal-plan";
import { formatDateLong } from "@/lib/format";

export const metadata: Metadata = { title: "Fiók" };

export default function ProfilePage() {
  const p = savedDeliveryPreferences;
  const slot = [...DELIVERY_TIME_SLOTS, ...PICKUP_TIME_SLOTS].find((s) => s.id === p.timeSlotId);
  const deliveryDetail =
    p.mode === "kiszallitas" ? `Kiszállítás · ${p.address.street} · ${slot?.label}` : `Személyes átvétel · ${slot?.label}`;

  return (
    <Screen className="max-w-2xl">
      <ScreenHeader title="Fiók" account={false} />

      <div className="mb-9 flex items-center gap-4">
        <span className="flex size-16 shrink-0 items-center justify-center rounded-full bg-forest-800 font-display text-[1.25rem] font-bold text-cream">
          {customer.lastName[0]}
          {customer.firstName[0]}
        </span>
        <div className="min-w-0">
          <p className="font-display text-[1.25rem] font-bold text-ink">{customerFullName}</p>
          <p className="truncate text-[14px] text-muted">{customer.email}</p>
          <p className="text-[13px] text-muted">Ügyfél {formatDateLong(customer.memberSince)} óta</p>
        </div>
      </div>

      <div className="flex flex-col gap-7">
        <SettingsGroup title="Beállítások">
          <SettingsRow href="/profil/adatok" icon={UserRound} title="Személyes adatok" detail={`${customer.email} · ${customer.phone}`} />
          <SettingsRow href="/szallitas" icon={Truck} title="Szállítás" detail={deliveryDetail} />
          <SettingsRow href="/etrend-feltoltes" icon={FileText} title="Étrend és feltöltés" detail={`Aktív: ${currentDiet.title}`} />
          <SettingsRow href="/rendeleseim" icon={ReceiptText} title="Rendelések és fizetések" detail="Korábbi rendelések, fizetési állapot" />
        </SettingsGroup>

        <SettingsGroup title="Jogi információk">
          <SettingsRow href="/aszf" icon={Scale} title="Általános szerződési feltételek" />
          <SettingsRow href="/adatkezeles" icon={ShieldCheck} title="Adatkezelési tájékoztató" detail="Személyes és egészségügyi adatok" />
        </SettingsGroup>

        <SettingsGroup>
          <SettingsRow href="/belepes" icon={LogOut} title="Kijelentkezés" tone="danger" />
        </SettingsGroup>
      </div>
    </Screen>
  );
}
