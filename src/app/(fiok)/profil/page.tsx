import type { Metadata } from "next";
import { Bell, FileText, HeartPulse, LogOut, ReceiptText, Scale, ShieldCheck, Target, Truck, UserRound } from "lucide-react";
import { Screen, ScreenHeader } from "@/components/app/Screen";
import { SettingsGroup, SettingsRow } from "@/components/app/Settings";
import { HapticsToggle } from "@/components/app/HapticsToggle";
import { customer, customerFullName, savedDeliveryPreferences } from "@/data/customer";
import { DELIVERY_TIME_SLOTS, PICKUP_TIME_SLOTS } from "@/data/ordering";
import { currentDiet } from "@/data/meal-plan";
import { formatDateLong } from "@/lib/format";
import { todayIso } from "@/lib/ordering/calendar";
import { logoutAction } from "@/app/actions/auth";
import { liveCustomer } from "@/server/auth/session";
import { getMyAccount, getMyActiveDiet, getMyDeliveryProfile } from "@/server/dal/customer";
import { getMyHealthProfile } from "@/server/dal/allergies";
import { unreadNotificationCount } from "@/server/dal/notifications";
import { ALLERGEN_LABEL } from "@/lib/admin-labels";

export const metadata: Metadata = { title: "Fiók" };

function requestTime() {
  return Date.now();
}

export default async function ProfilePage() {
  const live = await liveCustomer();
  const [person, p, diet, health, unread] = live
    ? await Promise.all([
        getMyAccount(live.db, live.user),
        getMyDeliveryProfile(live.db, live.user),
        getMyActiveDiet(live.db, live.user, todayIso(requestTime())),
        getMyHealthProfile(live.db, live.user),
        unreadNotificationCount(live.db, live.user),
      ])
    : [{ ...customer }, savedDeliveryPreferences, currentDiet, null, 0];
  const recorded = health ? (Object.keys(health.allergies) as (keyof typeof ALLERGEN_LABEL)[]) : [];
  const healthDetail = !health
    ? "Allergiák, intoleranciák, kerülendő alapanyagok"
    : recorded.length + health.dislikes.length === 0
      ? "Nincs megadva"
      : [recorded.map((a) => ALLERGEN_LABEL[a].split(" ")[0].toLowerCase()).join(", "), health.dislikes.length ? `${health.dislikes.length} kerülendő alapanyag` : ""]
          .filter(Boolean)
          .join(" · ");
  const fullName = live ? `${person.lastName} ${person.firstName}` : customerFullName;
  const slot = p && [...DELIVERY_TIME_SLOTS, ...PICKUP_TIME_SLOTS].find((s) => s.id === p.timeSlotId);
  const deliveryDetail = !p
    ? "Még nincs megadva"
    : p.mode === "kiszallitas"
      ? `Kiszállítás · ${p.address.street} · ${slot?.label}`
      : `Személyes átvétel · ${slot?.label}`;

  return (
    <Screen className="max-w-2xl">
      <ScreenHeader title="Fiók" account={false} />

      <div className="mb-9 flex items-center gap-4">
        <span className="type-title flex size-16 shrink-0 items-center justify-center rounded-full bg-forest-800 text-cream">
          {person.lastName[0]}
          {person.firstName[0]}
        </span>
        <div className="min-w-0">
          <p className="type-title text-ink">{fullName}</p>
          <p className="truncate type-small text-muted">{person.email}</p>
          <p className="type-small text-muted">Ügyfél {formatDateLong(person.memberSince)} óta</p>
        </div>
      </div>

      <div className="flex flex-col gap-7">
        <SettingsGroup title="Beállítások">
          <SettingsRow href="/profil/adatok" icon={UserRound} title="Személyes adatok" detail={`${person.email} · ${person.phone}`} />
          <SettingsRow href="/profil/allergiak" icon={HeartPulse} title="Allergiák és kerülendők" detail={healthDetail} />
          <SettingsRow href="/szallitas" icon={Truck} title="Szállítás" detail={deliveryDetail} />
          <SettingsRow href="/etrend-tervezo" icon={Target} title="Céljaim és saját étrend" detail="Napi célértékek, MI-vel tervezett heti étrend" />
          <SettingsRow href="/etrend-feltoltes" icon={FileText} title="Étrend és feltöltés" detail={diet ? `Aktív: ${diet.title}` : "Még nincs jóváhagyott étrend"} />
          <SettingsRow href="/rendeleseim" icon={ReceiptText} title="Rendelések és fizetések" detail="Korábbi rendelések, fizetési állapot" />
          <SettingsRow href="/ertesitesek" icon={Bell} title="Értesítések" detail={unread > 0 ? `${unread} olvasatlan` : "Rendelések, ételcserék, visszatérítések"} />
          <HapticsToggle />
        </SettingsGroup>

        <SettingsGroup title="Jogi információk">
          <SettingsRow href="/aszf" icon={Scale} title="Általános szerződési feltételek" />
          <SettingsRow href="/adatkezeles" icon={ShieldCheck} title="Adatkezelési tájékoztató" detail="Személyes és egészségügyi adatok" />
        </SettingsGroup>

        <SettingsGroup>
          {live ? (
            <SettingsRow action={logoutAction} icon={LogOut} title="Kijelentkezés" tone="danger" />
          ) : (
            <SettingsRow href="/belepes" icon={LogOut} title="Kijelentkezés" tone="danger" />
          )}
        </SettingsGroup>
      </div>
    </Screen>
  );
}
