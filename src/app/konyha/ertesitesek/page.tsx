import type { Metadata } from "next";
import { Inbox } from "@/components/notifications/Inbox";
import { liveKitchen } from "@/server/auth/session";
import { listMyNotifications } from "@/server/dal/notifications";

export const metadata: Metadata = { title: "Értesítések" };

/** The kitchen's notices: cancelled orders, held and released lines of confirmed orders. Never e-mailed. */
export default async function KitchenInboxPage() {
  const { db, user } = await liveKitchen();
  const inbox = await listMyNotifications(db, user);
  return (
    <>
      <h1 className="mb-4 font-display text-[26px] font-medium text-ink">Értesítések</h1>
      <div className="max-w-3xl">
        <Inbox items={inbox.items} unread={inbox.unread} empty="Nincs konyhai értesítés." />
      </div>
    </>
  );
}
