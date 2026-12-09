import type { Metadata } from "next";
import { connection } from "next/server";
import { Screen, ScreenHeader } from "@/components/app/Screen";
import { HealthForm } from "@/components/account/HealthForm";
import { Notice } from "@/components/ui/Notice";
import { liveCustomer } from "@/server/auth/session";
import { getMyHealthProfile } from "@/server/dal/allergies";

export const metadata: Metadata = { title: "Allergiák és kerülendők" };

export default async function AllergiesPage() {
  const live = await liveCustomer();
  if (!live) {
    return (
      <Screen className="max-w-2xl">
        <ScreenHeader back={{ href: "/profil", label: "Fiók" }} title="Allergiák és kerülendők" />
        <Notice tone="info">Az előnézetben nincs fiók és mentés: az allergiákat bejelentkezve, a saját fiókodban adhatod meg.</Notice>
      </Screen>
    );
  }
  await connection();
  const profile = await getMyHealthProfile(live.db, live.user);
  return (
    <Screen className="max-w-2xl">
      <ScreenHeader back={{ href: "/profil", label: "Fiók" }} eyebrow="Egészségügyi adat · bizalmasan kezeljük" title="Allergiák és kerülendők" />
      <HealthForm profile={profile} />
    </Screen>
  );
}
