import type { Metadata } from "next";
import { Screen, ScreenHeader } from "@/components/app/Screen";
import { ProfileForm } from "@/components/account/ProfileForm";

export const metadata: Metadata = { title: "Személyes adatok" };

export default function PersonalDetailsPage() {
  return (
    <Screen className="max-w-2xl">
      <ScreenHeader back={{ href: "/profil", label: "Fiók" }} title="Személyes adatok" />
      <ProfileForm />
    </Screen>
  );
}
