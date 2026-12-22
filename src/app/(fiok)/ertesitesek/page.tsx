import type { Metadata } from "next";
import { Screen, ScreenHeader } from "@/components/app/Screen";
import { Inbox } from "@/components/notifications/Inbox";
import { liveCustomer } from "@/server/auth/session";
import { listMyNotifications } from "@/server/dal/notifications";

export const metadata: Metadata = { title: "Értesítések" };

/** The guest's notifications: orders, held or swapped meals, refunds, the trainer and the diet. */
export default async function GuestInboxPage() {
  const live = await liveCustomer();
  const inbox = live ? await listMyNotifications(live.db, live.user) : { items: [], unread: 0 };
  return (
    <Screen className="max-w-2xl">
      <ScreenHeader back={{ href: "/profil", label: "Fiók" }} title="Értesítések" />
      <Inbox items={inbox.items} unread={inbox.unread} />
    </Screen>
  );
}
