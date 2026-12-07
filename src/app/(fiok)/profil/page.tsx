import { Screen } from "@/components/app/Screen";
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, FileText, LogOut, ReceiptText, Scale, Truck } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { ProfileForm } from "@/components/account/ProfileForm";
import { customer, customerFullName, savedDeliveryPreferences } from "@/data/customer";
import { DELIVERY_TIME_SLOTS, PICKUP_TIME_SLOTS } from "@/data/ordering";
import { currentDiet } from "@/data/meal-plan";
import { formatDateLong } from "@/lib/format";

export const metadata: Metadata = { title: "Profil" };

function SettingRow({ href, icon: Icon, title, detail }: { href: string; icon: LucideIcon; title: string; detail: string }) {
  return (
    <li>
      <Link href={href} className="flex items-center gap-4 px-5 py-3.5 transition-colors hover:bg-sand-100/50">
        <Icon className="size-[18px] shrink-0 text-forest-800" strokeWidth={1.75} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-[14.5px] font-semibold text-ink">{title}</span>
          <span className="block truncate text-[12.5px] text-muted">{detail}</span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
      </Link>
    </li>
  );
}

export default function ProfilePage() {
  const p = savedDeliveryPreferences;
  const slot = [...DELIVERY_TIME_SLOTS, ...PICKUP_TIME_SLOTS].find((s) => s.id === p.timeSlotId);
  const deliveryDetail =
    p.mode === "kiszallitas"
      ? `Kiszállítás · ${p.address.postalCode} ${p.address.city}, ${p.address.street} · ${slot?.label}`
      : `Személyes átvétel · ${slot?.label}`;

  return (
    <Screen className="flex flex-col gap-5">
      <PageHeader eyebrow={`Ügyfél ${formatDateLong(customer.memberSince)} óta`} title={customerFullName} />

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <h2 className="border-b border-sand-200 px-5 py-3.5 font-display text-[15px] font-bold text-ink">Személyes adatok</h2>
          <div className="p-5">
            <ProfileForm />
          </div>
        </Card>

        <div className="flex flex-col gap-5">
          <Card>
            <h2 className="border-b border-sand-200 px-5 py-3.5 font-display text-[15px] font-bold text-ink">Beállítások</h2>
            <ul className="divide-y divide-sand-200">
              <SettingRow href="/szallitas" icon={Truck} title="Szállítási beállítások" detail={deliveryDetail} />
              <SettingRow href="/etrend-feltoltes" icon={FileText} title="Étrendjeim" detail={`Aktív: ${currentDiet.title}`} />
              <SettingRow href="/rendeleseim" icon={ReceiptText} title="Rendelések és fizetések" detail="Korábbi rendelések, fizetési állapot" />
            </ul>
          </Card>

          <Card>
            <ul className="divide-y divide-sand-200">
              <SettingRow href="/aszf" icon={Scale} title="Általános szerződési feltételek" detail="ÁSZF" />
              <SettingRow href="/adatkezeles" icon={Scale} title="Adatkezelési tájékoztató" detail="Személyes és egészségügyi adatok kezelése" />
              <SettingRow href="/belepes" icon={LogOut} title="Kijelentkezés" detail={customer.email} />
            </ul>
          </Card>
        </div>
      </div>
    </Screen>
  );
}
