import type { Metadata } from "next";
import { Screen, ScreenHeader } from "@/components/app/Screen";
import { ProfileForm } from "@/components/account/ProfileForm";
import { liveCustomer } from "@/server/auth/session";
import { getMyAccount } from "@/server/dal/customer";

export const metadata: Metadata = { title: "Személyes adatok" };

export default async function PersonalDetailsPage() {
  const live = await liveCustomer();
  const account = live ? await getMyAccount(live.db, live.user) : undefined;
  return (
    <Screen className="max-w-2xl">
      <ScreenHeader back={{ href: "/profil", label: "Fiók" }} title="Személyes adatok" />
      <ProfileForm account={account && { lastName: account.lastName, firstName: account.firstName, email: account.email, phone: account.phone }} />
    </Screen>
  );
}
